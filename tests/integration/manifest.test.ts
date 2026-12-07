// Manifest retur multi-tray dari unit (issue #13, PRD CSSD-02): unit menyatakan tray
// yang dikembalikan, CSSD menerima per baris, dan selisih tercatat di kedua sisi.
import { beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '@/server/db';
import type { Actor } from '@/server/identity';
import { saveSetTemplate } from '@/server/master';
import { DomainError, closeManifestLine, createReturnManifest, createTray, receiveManifestLine, receiveTray } from '@/server/workflow';
import { actorByUsername } from './helpers';

let admin: Actor;
let receiving: Actor;
let unitOk: Actor;
let unitVk: Actor;

// Isi set tes: 3 + 2 + 1 = 6 komponen.
const COMPONENTS = [
  { name: 'Klem', quantity: 3 },
  { name: 'Gunting', quantity: 2 },
  { name: 'Pinset', quantity: 1 },
];
const EXPECTED = 6;

beforeAll(async () => {
  admin = await actorByUsername('latihan.admin');
  receiving = await actorByUsername('latihan.penerimaan');
  unitOk = await actorByUsername('latihan.unit.ok');
  unitVk = await actorByUsername('latihan.unit.vk');

  await saveSetTemplate(admin, {
    code: 'MNF-SET',
    name: 'Set manifest',
    description: '',
    shelfLifeDays: 30,
    active: true,
    components: COMPONENTS,
  });
  const set = await prisma.setTemplate.findFirstOrThrow({ where: { facilityId: admin.facilityId, code: 'MNF-SET' } });
  for (const [code, unitId] of [
    ['TR-MNF-1', unitOk.unitId],
    ['TR-MNF-2', unitOk.unitId],
    ['TR-MNF-3', unitOk.unitId],
    ['TR-MNF-4', unitOk.unitId],
    ['TR-MNF-5', unitOk.unitId],
    ['TR-MNF-VK', unitVk.unitId],
  ] as const) {
    await createTray(admin, { code, setTemplateId: set.id, homeUnitId: unitId! });
  }
});

async function rejects(promise: Promise<unknown>, code: DomainError['code']) {
  const error = await promise.then(
    () => null,
    (caught: unknown) => caught,
  );
  expect(error).toBeInstanceOf(DomainError);
  expect((error as DomainError).code).toBe(code);
}

async function manifest(code: string) {
  return prisma.returnManifest.findFirstOrThrow({
    where: { facilityId: admin.facilityId, code },
    include: { lines: { include: { tray: true, case: true }, orderBy: { tray: { code: 'asc' } } } },
  });
}

function line(found: Awaited<ReturnType<typeof manifest>>, trayCode: string) {
  const item = found.lines.find((row) => row.tray.code === trayCode);
  if (!item) throw new Error(`Baris ${trayCode} tidak ada`);
  return item;
}

describe('manifest retur multi-tray', () => {
  it('hanya petugas unit yang membuat manifest, untuk tray miliknya, tanpa tray dobel', async () => {
    await rejects(createReturnManifest(receiving, { lines: [{ trayCode: 'TR-MNF-1', declaredCount: 6 }] }), 'CSSD_FORBIDDEN');
    await rejects(createReturnManifest(unitOk, { lines: [] }), 'CSSD_VALIDATION');
    await rejects(createReturnManifest(unitOk, { lines: [{ trayCode: 'TR-MNF-VK', declaredCount: 6 }] }), 'CSSD_VALIDATION');
    await rejects(createReturnManifest(unitOk, { lines: [{ trayCode: 'TR-TIDAK-ADA', declaredCount: 6 }] }), 'CSSD_NOT_FOUND');
    await rejects(
      createReturnManifest(unitOk, {
        lines: [
          { trayCode: 'TR-MNF-1', declaredCount: 6 },
          { trayCode: 'tr-mnf-1', declaredCount: 5 },
        ],
      }),
      'CSSD_VALIDATION',
    );
    await rejects(createReturnManifest(unitOk, { lines: [{ trayCode: 'TR-MNF-1', declaredCount: -1 }] }), 'CSSD_VALIDATION');
    expect(await prisma.returnManifest.count({ where: { facilityId: admin.facilityId } })).toBe(0);
  });

  it('manifest dua tray: satu diterima dengan selisih jumlah, satu tidak tiba', async () => {
    const created = await createReturnManifest(unitOk, {
      lines: [
        { trayCode: 'TR-MNF-1', declaredCount: 6 },
        { trayCode: 'TR-MNF-2', declaredCount: 6 },
      ],
      note: 'Retur pascaoperasi pagi',
    });
    expect(created.code).toMatch(/^RT-\d{4}$/);
    let found = await manifest(created.code);
    expect(found.status).toBe('OPEN');
    expect(found.originUnitId).toBe(unitOk.unitId);
    expect(found.lines.map((item) => [item.tray.code, item.declaredCount, item.outcome])).toEqual([
      ['TR-MNF-1', 6, 'PENDING'],
      ['TR-MNF-2', 6, 'PENDING'],
    ]);

    // Tray yang tercantum di manifest terbuka tidak bisa masuk lewat manifest lain.
    await rejects(createReturnManifest(unitOk, { lines: [{ trayCode: 'TR-MNF-1', declaredCount: 6 }] }), 'CSSD_INVALID_STATE');
    // Penerimaan langsung tanpa manifest diarahkan ke manifestnya.
    await rejects(receiveTray(receiving, { trayCode: 'TR-MNF-1', originUnitId: unitOk.unitId!, actualCount: 6 }), 'CSSD_INVALID_STATE');
    // Unit tidak menerima di CSSD.
    await rejects(
      receiveManifestLine(unitOk, { manifestCode: created.code, trayCode: 'TR-MNF-1', actualCount: 5, expectedVersion: found.version }),
      'CSSD_FORBIDDEN',
    );

    // Aktual 5 berbeda dari yang dinyatakan unit (6): wajib catatan.
    await rejects(
      receiveManifestLine(receiving, { manifestCode: created.code, trayCode: 'TR-MNF-1', actualCount: 5, expectedVersion: found.version }),
      'CSSD_VALIDATION',
    );
    const opened = await receiveManifestLine(receiving, {
      manifestCode: created.code,
      trayCode: 'TR-MNF-1',
      actualCount: 5,
      conditionNote: 'Satu klem tidak ada di tray',
      expectedVersion: found.version,
    });
    expect(opened.originUnitId).toBe(unitOk.unitId);
    expect(opened.expectedCount).toBe(EXPECTED);
    expect(opened.actualCount).toBe(5);

    found = await manifest(created.code);
    expect(found.status).toBe('OPEN');
    expect(line(found, 'TR-MNF-1').outcome).toBe('RECEIVED');
    expect(line(found, 'TR-MNF-1').case?.code).toBe(opened.code);
    expect(line(found, 'TR-MNF-1').note).toBe('Satu klem tidak ada di tray');

    // Baris yang sudah diterima tidak bisa diterima atau ditutup lagi.
    await rejects(
      receiveManifestLine(receiving, { manifestCode: created.code, trayCode: 'TR-MNF-1', actualCount: 6, expectedVersion: found.version }),
      'CSSD_INVALID_STATE',
    );

    // Tray yang tidak tiba ditutup dengan catatan wajib.
    await rejects(
      closeManifestLine(receiving, { manifestCode: created.code, trayCode: 'TR-MNF-2', note: '', expectedVersion: found.version }),
      'CSSD_VALIDATION',
    );
    await closeManifestLine(receiving, {
      manifestCode: created.code,
      trayCode: 'TR-MNF-2',
      note: 'Tray tidak ada di troli retur',
      expectedVersion: found.version,
    });
    found = await manifest(created.code);
    expect(line(found, 'TR-MNF-2').outcome).toBe('NOT_ARRIVED');
    expect(line(found, 'TR-MNF-2').closedBy).toBe(receiving.id);
    expect(found.status).toBe('COMPLETED');
    expect(found.completedAt).not.toBeNull();

    const trail = await prisma.auditEvent.findMany({
      where: { facilityId: admin.facilityId, related: { contains: ` ${created.code} ` } },
      orderBy: { occurredAt: 'asc' },
    });
    expect(trail.map((item) => item.action)).toEqual(
      expect.arrayContaining(['Manifest retur dibuat', 'Tray diterima', 'Tray tidak tiba', 'Manifest retur selesai']),
    );
  });

  it('dua petugas menerima baris yang sama: hanya satu yang menang', async () => {
    const created = await createReturnManifest(unitOk, { lines: [{ trayCode: 'TR-MNF-3', declaredCount: 6 }] });
    const { version } = await manifest(created.code);
    const attempt = () =>
      receiveManifestLine(receiving, { manifestCode: created.code, trayCode: 'TR-MNF-3', actualCount: 6, expectedVersion: version });
    const results = await Promise.allSettled([attempt(), attempt()]);
    expect(results.filter((item) => item.status === 'fulfilled')).toHaveLength(1);
    const failed = results.find((item) => item.status === 'rejected');
    expect((failed as PromiseRejectedResult).reason).toBeInstanceOf(DomainError);
    expect(((failed as PromiseRejectedResult).reason as DomainError).code).toBe('CSSD_VERSION_CONFLICT');
    expect(await prisma.reprocessingCase.count({ where: { tray: { code: 'TR-MNF-3' } } })).toBe(1);
  });

  it('versi manifest yang sudah usang ditolak; kode manifest tak dikenal ditolak', async () => {
    const created = await createReturnManifest(unitOk, {
      lines: [
        { trayCode: 'TR-MNF-4', declaredCount: 6 },
        { trayCode: 'TR-MNF-5', declaredCount: 6 },
      ],
    });
    const stale = (await manifest(created.code)).version;
    await receiveManifestLine(receiving, { manifestCode: created.code, trayCode: 'TR-MNF-4', actualCount: 6, expectedVersion: stale });
    await rejects(
      closeManifestLine(receiving, { manifestCode: created.code, trayCode: 'TR-MNF-5', note: 'Tidak datang', expectedVersion: stale }),
      'CSSD_VERSION_CONFLICT',
    );
    await rejects(
      receiveManifestLine(receiving, { manifestCode: 'RT-9999', trayCode: 'TR-MNF-5', actualCount: 6, expectedVersion: 1 }),
      'CSSD_NOT_FOUND',
    );
    expect((await manifest(created.code)).status).toBe('OPEN');
  });
});
