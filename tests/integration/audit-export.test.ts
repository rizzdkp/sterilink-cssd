// Ekspor CSV audit dengan rantai hash yang bisa diverifikasi di luar aplikasi (issue #54).
import { describe, expect, it } from 'vitest';
import { GENESIS_HASH, computeAuditHash, verifyAuditChain } from '@/server/audit';
import { prisma } from '@/server/db';
import { buildExport, resolvePeriod } from '@/server/reports';
import { DomainError, audit } from '@/server/workflow';
import { actorByUsername } from './helpers';

/** Parser CSV RFC 4180 yang mempertahankan spasi awal/akhir (penting untuk kolom `related`). */
function parseCsv(raw: string): Record<string, string>[] {
  const input = raw.startsWith('\uFEFF') ? raw.slice(1) : raw;
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let index = 0; index < input.length; index++) {
    const ch = input[index]!;
    if (inQuotes) {
      if (ch === '"') {
        if (input[index + 1] === '"') {
          cell += '"';
          index++;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\r') {
      if (input[index + 1] === '\n') index++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else if (ch === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }

  const [header, ...body] = rows;
  if (!header) return [];
  return body
    .filter((values) => values.length > 1 || (values[0] ?? '') !== '')
    .map((values) => Object.fromEntries(header.map((name, column) => [name, values[column] ?? ''])));
}

/** Lepas satu tanda kutip tunggal pembuka yang ditambahkan csvCell untuk menetralkan formula injection. */
function unguardFormulaCell(value: string): string {
  return /^'[=+\-@\t\r]/.test(value) ? value.slice(1) : value;
}

/** Hitung ulang hash satu baris CSV berantai memakai computeAuditHash dari src/server/audit.ts. */
function recomputeFromCsvRow(row: Record<string, string>): string {
  const detailText = unguardFormulaCell(row.keterangan ?? '');
  return computeAuditHash({
    prevHash: unguardFormulaCell(row.prev_hash ?? ''),
    seq: Number(unguardFormulaCell(row.seq ?? '')),
    facilityId: unguardFormulaCell(row.facility_id ?? ''),
    occurredAt: new Date(unguardFormulaCell(row.waktu_utc ?? '')),
    actorId: unguardFormulaCell(row.actor_id ?? ''),
    actorName: unguardFormulaCell(row.pelaku ?? ''),
    actorRole: unguardFormulaCell(row.peran ?? ''),
    action: unguardFormulaCell(row.kejadian ?? ''),
    entityType: unguardFormulaCell(row.entity_type ?? ''),
    entityCode: unguardFormulaCell(row.kode ?? ''),
    related: unguardFormulaCell(row.related ?? ''),
    detail: detailText === '' ? null : detailText,
  });
}

describe('ekspor CSV audit dengan rantai hash (Issue #54)', () => {
  it('memuat seluruh field hash, menjaga proteksi formula injection, menandai pra-rantai, dan hash cocok saat dihitung ulang dari CSV', async () => {
    const auditor = await actorByUsername('latihan.auditor');
    const admin = await actorByUsername('latihan.admin');
    const facility = await prisma.facility.create({
      data: { code: `FAC-EXPHASH-${Date.now()}`, name: 'RS Uji Ekspor Hash', timeZone: 'Asia/Jakarta' },
    });
    const scopedAuditor = { ...auditor, facilityId: facility.id };
    const scopedAdmin = { ...admin, facilityId: facility.id };

    // Satu baris lama sebelum rantai (tanpa seq/prevHash/hash).
    await prisma.auditEvent.create({
      data: {
        facilityId: facility.id,
        actorId: scopedAdmin.id,
        actorName: scopedAdmin.name,
        actorRole: scopedAdmin.roleLabel,
        action: 'Kejadian pra-rantai',
        entityType: 'FACILITY',
        entityCode: 'PRA-01',
        related: ' PRA-01 ',
        detail: 'Data sebelum migrasi rantai hash',
      },
    });

    // Beberapa baris berantai termasuk detail null dan teks pemicu formula injection (=, +, -, @, koma, kutip).
    await prisma.$transaction(async (tx) => {
      await audit(tx, scopedAdmin, 'Set ditambahkan', 'SET', 'SET-H01', ['SET-H01'], 'Set dasar tanpa formula');
      await audit(tx, scopedAdmin, 'Siklus dimulai', 'LOAD', 'BT-H01', ['PK-H01', 'PK-H02']);
      await audit(tx, scopedAdmin, 'Catatan formula', 'TRAY', 'TR-H01', ['TR-H01'], '=SUM(A1:A5); "uji", +62');
      await audit(tx, scopedAdmin, 'Catatan minus', 'TRAY', 'TR-H02', ['TR-H02'], '-pengurangan stok');
      await audit(tx, scopedAdmin, 'Catatan at', 'TRAY', 'TR-H03', ['TR-H03'], '@rujukan SOP');
    });

    const period = resolvePeriod('Asia/Jakarta');
    const exported = await buildExport(scopedAuditor, 'audit', period);

    // Kolom lama tetap berada di depan; tidak ada kolom identitas pasien.
    const firstLine = exported.csv.replace(/^\uFEFF/, '').split('\r\n')[0] ?? '';
    expect(firstLine.startsWith('waktu_utc,kejadian,kode,pelaku,peran,keterangan,')).toBe(true);
    expect(firstLine).not.toMatch(/pasien|patient|rm|nik/i);

    // Perlindungan formula injection tetap aktif di berkas CSV mentah.
    expect(exported.csv).toContain(`"'=SUM(A1:A5); ""uji"", +62"`);
    expect(exported.csv).toContain(`'-pengurangan stok`);
    expect(exported.csv).toContain(`'@rujukan SOP`);

    const rows = parseCsv(exported.csv);
    expect(rows).toHaveLength(6);

    // Baris sebelum rantai ditandai jelas dan berada sebelum baris berantai.
    const preChain = rows.filter((row) => row.status_rantai === 'sebelum rantai');
    expect(preChain).toHaveLength(1);
    expect(preChain[0]).toMatchObject({
      kode: 'PRA-01',
      status_rantai: 'sebelum rantai',
      seq: '',
      prev_hash: '',
      hash: '',
    });

    // Baris berantai terurut menurut seq, setiap hash cocok dihitung ulang dari CSV, dan prev_hash bersambung.
    const chained = rows.filter((row) => row.status_rantai === 'berantai');
    expect(chained).toHaveLength(5);
    expect(chained.map((row) => Number(row.seq))).toEqual([1, 2, 3, 4, 5]);
    expect(chained[0]?.prev_hash).toBe(GENESIS_HASH);

    for (let index = 0; index < chained.length; index++) {
      const current = chained[index]!;
      expect(recomputeFromCsvRow(current)).toBe(current.hash);
      if (index > 0) {
        const previous = chained[index - 1]!;
        expect(current.prev_hash).toBe(previous.hash);
      }
    }

    // Ekspor tetap tercatat sebagai kejadian audit dan menjaga rantai fasilitas tetap utuh.
    const exportLogs = await prisma.auditEvent.findMany({
      where: { facilityId: facility.id, action: 'Data diekspor', entityCode: 'audit' },
    });
    expect(exportLogs).toHaveLength(1);
    expect((await verifyAuditChain(facility.id)).status).toBe('ok');
  });

  it('perubahan satu sel di CSV terdeteksi saat verifikasi ulang dan izin audit:read tetap ditegakkan', async () => {
    const auditor = await actorByUsername('latihan.auditor');
    const machine = await actorByUsername('latihan.mesin');
    const facility = await prisma.facility.create({
      data: { code: `FAC-EXPTAMP-${Date.now()}`, name: 'RS Uji Tamper CSV', timeZone: 'Asia/Jakarta' },
    });
    const scopedAuditor = { ...auditor, facilityId: facility.id };
    const scopedMachine = { ...machine, facilityId: facility.id };

    await prisma.$transaction(async (tx) => {
      await audit(tx, scopedAuditor, 'Langkah satu', 'TRAY', 'TM-01', ['TM-01'], 'asli satu');
      await audit(tx, scopedAuditor, 'Langkah dua', 'TRAY', 'TM-02', ['TM-02'], 'asli dua');
      await audit(tx, scopedAuditor, 'Langkah tiga', 'TRAY', 'TM-03', ['TM-03'], 'asli tiga');
    });

    const period = resolvePeriod('Asia/Jakarta');
    // Peran tanpa audit:read tetap ditolak.
    const forbidden = await buildExport(scopedMachine, 'audit', period).then(
      () => null,
      (error: unknown) => error,
    );
    expect(forbidden).toBeInstanceOf(DomainError);
    expect((forbidden as DomainError).code).toBe('CSSD_FORBIDDEN');

    const exported = await buildExport(scopedAuditor, 'audit', period);

    // Ubah satu sel pada baris kedua di CSV: hash baris itu tidak lagi cocok.
    const tamperedCsv = exported.csv.replace('asli dua', 'diubah dua');
    const tamperedRows = parseCsv(tamperedCsv).filter((row) => row.status_rantai === 'berantai');
    expect(recomputeFromCsvRow(tamperedRows[0]!)).toBe(tamperedRows[0]!.hash);
    expect(recomputeFromCsvRow(tamperedRows[1]!)).not.toBe(tamperedRows[1]!.hash);
    expect(recomputeFromCsvRow(tamperedRows[2]!)).toBe(tamperedRows[2]!.hash);

    // Potongan dengan filter kode: baris terpilih tetap bisa dihitung ulang hash-nya meski seq melompat.
    const filtered = await buildExport(scopedAuditor, 'audit', period, { code: 'TM-02' });
    const filteredRows = parseCsv(filtered.csv);
    expect(filteredRows).toHaveLength(1);
    expect(Number(filteredRows[0]!.seq)).toBe(2);
    expect(recomputeFromCsvRow(filteredRows[0]!)).toBe(filteredRows[0]!.hash);
  });
});
