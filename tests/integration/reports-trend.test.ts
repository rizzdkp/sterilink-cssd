// Tes integrasi tren laporan bulanan (Issue #6 / PRD CSSD-10 P-15, P-16):
// batas bulan di zona fasilitas, lintas zona waktu (WIB/WITA/WIT), periode kosong
// bukan 0%, kecocokan agregasi dengan getReport, hak akses dan ekspor CSV audit.
import { beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '@/server/db';
import type { Actor } from '@/server/identity';
import { buildExport, getReport, getReportTrend, resolveMonthlyBuckets, resolvePeriod, resolveTrendPeriod } from '@/server/reports';
import { DomainError } from '@/server/workflow';
import { actorByUsername } from './helpers';

let supervisor: Actor;
let auditor: Actor;
let machine: Actor;

beforeAll(async () => {
  supervisor = await actorByUsername('latihan.supervisor');
  auditor = await actorByUsername('latihan.auditor');
  machine = await actorByUsername('latihan.mesin');
});

async function rejects(promise: Promise<unknown>, code: DomainError['code']) {
  const error = await promise.then(
    () => null,
    (caught: unknown) => caught,
  );
  expect(error).toBeInstanceOf(DomainError);
  expect((error as DomainError).code).toBe(code);
}

let seq = 1;
async function seedCaseWithEvents(params: {
  receivedAt: Date;
  cleaningAt?: Date;
  cleaningOutcome?: 'PASS' | 'FAIL';
  inspectionAt?: Date;
  inspectionOutcome?: 'PASS' | 'FAIL';
  releasedAt?: Date;
  dispatchedAt?: Date;
  ackAt?: Date;
  ackOutcome?: 'RECEIVED' | 'REJECTED';
}) {
  const idTag = `TREND-${seq++}`;
  const facilityId = supervisor.facilityId;
  const set = await prisma.setTemplate.findFirstOrThrow({ where: { facilityId, code: 'SET-BEDAH-MAYOR' } });
  // Kasus dan inspeksi merujuk versi resep set yang berlaku (issue #4).
  const recipe = await prisma.setRecipe.findFirstOrThrow({ where: { setTemplateId: set.id }, orderBy: { version: 'desc' } });
  const unit = await prisma.unit.findFirstOrThrow({ where: { facilityId, code: 'OK' } });
  const device = await prisma.device.findFirstOrThrow({ where: { facilityId, code: 'UAP-01' } });
  const tray = await prisma.tray.create({
    data: { facilityId, code: `TR-${idTag}`, setTemplateId: set.id, homeUnitId: unit.id },
  });
  const kase = await prisma.reprocessingCase.create({
    data: {
      facilityId,
      code: `KS-${idTag}`,
      trayId: tray.id,
      recipeId: recipe.id,
      originUnitId: unit.id,
      status: 'PACKAGED',
      expectedCount: 15,
      actualCount: 15,
      receivedBy: supervisor.id,
      receivedAt: params.receivedAt,
      recordedAt: params.receivedAt,
    },
  });

  if (params.cleaningAt && params.cleaningOutcome) {
    await prisma.cleaningRun.create({
      data: {
        caseId: kase.id,
        attempt: 1,
        outcome: params.cleaningOutcome,
        actorId: supervisor.id,
        occurredAt: params.cleaningAt,
      },
    });
  }

  if (params.inspectionAt && params.inspectionOutcome) {
    await prisma.inspection.create({
      data: {
        caseId: kase.id,
        recipeId: recipe.id,
        outcome: params.inspectionOutcome,
        actualCount: 15,
        actorId: supervisor.id,
        occurredAt: params.inspectionAt,
      },
    });
  }

  let loadId: string | undefined;
  if (params.releasedAt) {
    const load = await prisma.load.create({
      data: {
        facilityId,
        code: `BT-${idTag}`,
        setTemplateId: set.id,
        originUnitId: unit.id,
        setCount: 1,
        method: 'STEAM',
        processStatus: 'CYCLE_COMPLETED',
        qualityStatus: 'RELEASED',
        queueStatus: 'RELEASED',
        deviceId: device.id,
        startedAt: params.receivedAt,
        completedAt: params.releasedAt,
        releasedAt: params.releasedAt,
      },
    });
    loadId = load.id;
  }

  const pack = await prisma.package.create({
    data: {
      facilityId,
      code: `PK-${idTag}`,
      caseId: kase.id,
      trayId: tray.id,
      setTemplateId: set.id,
      originUnitId: unit.id,
      loadId,
      qualityStatus: params.releasedAt ? 'RELEASED' : 'PENDING',
      position: params.dispatchedAt ? 'DISPATCHED' : 'AVAILABLE',
      createdAt: params.receivedAt,
    },
  });

  if (params.dispatchedAt) {
    const handover = await prisma.handover.create({
      data: {
        facilityId,
        code: `ST-${idTag}`,
        destinationUnitId: unit.id,
        dispatchedBy: supervisor.id,
        dispatchedAt: params.dispatchedAt,
      },
    });
    await prisma.handoverLine.create({
      data: {
        handoverId: handover.id,
        packageId: pack.id,
        outcome: params.ackOutcome ?? 'PENDING',
        ackBy: params.ackAt ? supervisor.id : null,
        ackAt: params.ackAt ?? null,
      },
    });
  }
}

describe('batas bulan dan zona waktu tren laporan', () => {
  it('resolveMonthlyBuckets memotong batas bulan di zona fasilitas termasuk tahun kabisat dan lintas tahun', () => {
    const crossYear = resolvePeriod('Asia/Jakarta', '2025-12-15', '2026-02-10');
    const buckets = resolveMonthlyBuckets('Asia/Jakarta', crossYear);
    expect(buckets.map((b) => [b.month, b.label, b.from, b.to])).toEqual([
      ['2025-12', 'Des 2025', '2025-12-15', '2025-12-31'],
      ['2026-01', 'Jan 2026', '2026-01-01', '2026-01-31'],
      ['2026-02', 'Feb 2026', '2026-02-01', '2026-02-10'],
    ]);
    // 2026-01-01 00:00 WIB = 2025-12-31T17:00:00.000Z
    expect(buckets[0]!.end.toISOString()).toBe('2025-12-31T17:00:00.000Z');
    expect(buckets[1]!.start.toISOString()).toBe('2025-12-31T17:00:00.000Z');
    // 2026-02-01 00:00 WIB = 2026-01-31T17:00:00.000Z
    expect(buckets[1]!.end.toISOString()).toBe('2026-01-31T17:00:00.000Z');
    expect(buckets[2]!.start.toISOString()).toBe('2026-01-31T17:00:00.000Z');

    // Tahun kabisat 2024: Februari berakhir 29.
    const leap = resolvePeriod('Asia/Jayapura', '2024-02-01', '2024-03-05');
    const leapBuckets = resolveMonthlyBuckets('Asia/Jayapura', leap);
    expect(leapBuckets[0]!.to).toBe('2024-02-29');
    // 2024-03-01 00:00 WIT (+09) = 2024-02-29T15:00:00.000Z
    expect(leapBuckets[0]!.end.toISOString()).toBe('2024-02-29T15:00:00.000Z');
    expect(leapBuckets[1]!.start.toISOString()).toBe('2024-02-29T15:00:00.000Z');
  });

  it('resolveTrendPeriod menghitung 3, 6, 12 bulan terakhir hingga tanggal akhir periode', () => {
    const base = resolvePeriod('Asia/Jakarta', '2026-05-01', '2026-05-20');
    const six = resolveTrendPeriod('Asia/Jakarta', base, '6');
    expect(six.from).toBe('2025-12-01');
    expect(six.to).toBe('2026-05-20');
    expect(resolveMonthlyBuckets('Asia/Jakarta', six)).toHaveLength(6);

    const twelve = resolveTrendPeriod('Asia/Jakarta', base, '12');
    expect(twelve.from).toBe('2025-06-01');
    expect(twelve.to).toBe('2026-05-20');
    expect(resolveMonthlyBuckets('Asia/Jakarta', twelve)).toHaveLength(12);

    const same = resolveTrendPeriod('Asia/Jakarta', base, 'period');
    expect(same).toEqual(base);
  });
});

describe('getReportTrend: lintas batas bulan, zona waktu dan pembilang/penyebut', () => {
  it('memisahkan kejadian tepat di batas tengah malam zona fasilitas dan berpindah bulan sesuai zona waktu', async () => {
    // Tahun 2024 terisolasi dari data latihan (2026).
    // 2024-04-30T16:30:00Z:
    //   - Asia/Jakarta (+07): 2024-04-30 23:30 WIB -> April 2024
    //   - Asia/Makassar (+08): 2024-05-01 00:30 WITA -> Mei 2024
    //   - Asia/Jayapura (+09): 2024-05-01 01:30 WIT -> Mei 2024
    const boundaryUtc = new Date('2024-04-30T16:30:00.000Z');
    // 2024-04-30T17:00:00Z = tepat 2024-05-01 00:00 WIB -> Mei 2024 di semua zona Indonesia.
    const mayWibStartUtc = new Date('2024-04-30T17:00:00.000Z');
    // 2024-05-01T19:00:00Z = 2024-05-02 02:00 WIB -> Mei 2024, turnaround 26 jam dari mayWibStartUtc.
    const mayReleaseUtc = new Date('2024-05-01T19:00:00.000Z');

    await seedCaseWithEvents({
      receivedAt: boundaryUtc,
      cleaningAt: boundaryUtc,
      cleaningOutcome: 'FAIL',
      inspectionAt: boundaryUtc,
      inspectionOutcome: 'PASS',
    });
    await seedCaseWithEvents({
      receivedAt: mayWibStartUtc,
      cleaningAt: mayWibStartUtc,
      cleaningOutcome: 'PASS',
      inspectionAt: mayWibStartUtc,
      inspectionOutcome: 'FAIL',
      releasedAt: mayReleaseUtc,
      dispatchedAt: mayReleaseUtc,
      ackAt: mayReleaseUtc,
      ackOutcome: 'REJECTED',
    });

    // Uji di Asia/Jakarta (+07): 1 kasus di April (gagal dekontaminasi 1/1), 1 di Mei (lulus dekontaminasi 0/1), Juni kosong.
    const wibPeriod = resolvePeriod('Asia/Jakarta', '2024-04-01', '2024-06-30');
    const wibTrend = await getReportTrend(supervisor, wibPeriod);
    expect(wibTrend.timeZone).toBe('Asia/Jakarta');
    expect(wibTrend.points.map((p) => p.month)).toEqual(['2024-04', '2024-05', '2024-06']);

    const [aprWib, mayWib, junWib] = wibTrend.points;
    expect(aprWib!.volume.received).toBe(1);
    expect(aprWib!.cleaningFail).toEqual({ numerator: 1, denominator: 1 });
    expect(aprWib!.inspectionFail).toEqual({ numerator: 0, denominator: 1 });
    expect(aprWib!.turnaround).toEqual({ n: 0, median: null, p90: null });

    expect(mayWib!.volume.received).toBe(1);
    expect(mayWib!.volume.released).toBe(1);
    expect(mayWib!.volume.dispatched).toBe(1);
    expect(mayWib!.cleaningFail).toEqual({ numerator: 0, denominator: 1 });
    expect(mayWib!.inspectionFail).toEqual({ numerator: 1, denominator: 1 });
    expect(mayWib!.unitRejected).toEqual({ numerator: 1, denominator: 1 });
    expect(mayWib!.turnaround.n).toBe(1);
    expect(mayWib!.turnaround.median).toBeCloseTo(26, 5);
    expect(mayWib!.turnaround.p90).toBeCloseTo(26, 5);

    // Juni tanpa data sama sekali: penyebut 0 dan turnaround null (bukan 0%).
    expect(junWib!.volume.received).toBe(0);
    expect(junWib!.cleaningFail).toEqual({ numerator: 0, denominator: 0 });
    expect(junWib!.inspectionFail).toEqual({ numerator: 0, denominator: 0 });
    expect(junWib!.unitRejected).toEqual({ numerator: 0, denominator: 0 });
    expect(junWib!.turnaround).toEqual({ n: 0, median: null, p90: null });

    // Jumlah seluruh bulan cocok dengan ringkasan getReport pada periode yang sama.
    const summary = await getReport(supervisor, wibPeriod);
    const totalReceived = wibTrend.points.reduce((sum, p) => sum + p.volume.received, 0);
    const totalCleanDen = wibTrend.points.reduce((sum, p) => sum + p.cleaningFail.denominator, 0);
    const totalCleanNum = wibTrend.points.reduce((sum, p) => sum + p.cleaningFail.numerator, 0);
    expect(totalReceived).toBe(summary.volume.received);
    expect(totalCleanDen).toBe(summary.cleaningFail.denominator);
    expect(totalCleanNum).toBe(summary.cleaningFail.numerator);

    // Data UTC yang sama dilihat dari fasilitas zona Asia/Jayapura (+09):
    // boundaryUtc (2024-04-30T16:30Z = 2024-05-01 01:30 WIT) pindah ke Mei!
    const witActor: Actor = { ...supervisor, timeZone: 'Asia/Jayapura' };
    const witPeriod = resolvePeriod('Asia/Jayapura', '2024-04-01', '2024-06-30');
    const witTrend = await getReportTrend(witActor, witPeriod);
    const [aprWit, mayWit] = witTrend.points;
    expect(aprWit!.volume.received).toBe(0);
    expect(aprWit!.cleaningFail).toEqual({ numerator: 0, denominator: 0 });
    expect(mayWit!.volume.received).toBe(2);
    expect(mayWit!.cleaningFail).toEqual({ numerator: 1, denominator: 2 });
    expect(mayWit!.inspectionFail).toEqual({ numerator: 1, denominator: 2 });
  });

  it('memeriksa hak akses report:read dan mengekspor tren CSV dengan audit serta "Tidak ada data"', async () => {
    const period = resolvePeriod('Asia/Jakarta', '2024-04-01', '2024-06-30');
    await rejects(getReportTrend(machine, period), 'CSSD_FORBIDDEN');
    await rejects(buildExport(machine, 'trend', period), 'CSSD_FORBIDDEN');

    const beforeAudit = await prisma.auditEvent.count({ where: { action: 'Data diekspor', entityCode: 'trend', actorId: auditor.id } });
    const exported = await buildExport(auditor, 'trend', period);
    expect(exported.filename).toBe('cssd-trend-2024-04-01-2024-06-30.csv');
    expect(exported.rows).toBe(3);
    expect(exported.csv.startsWith('\uFEFFbulan,dari_tanggal,sampai_tanggal')).toBe(true);
    // Bulan kosong (2024-06) harus menulis "Tidak ada data", bukan "0%".
    const lines = exported.csv.trim().split('\r\n');
    const juneLine = lines.find((line) => line.startsWith('2024-06,'));
    expect(juneLine).toBeDefined();
    expect(juneLine).toContain('Tidak ada data');
    expect(juneLine).not.toContain('0.0%');
    // Bulan dengan 0 gagal dari 1 percobaan (2024-05 dekontaminasi) menulis 0.0% dengan pembilang 0 dan penyebut 1.
    const mayLine = lines.find((line) => line.startsWith('2024-05,'));
    expect(mayLine).toBeDefined();
    expect(mayLine).toContain(',0,1,0.0%,');

    const afterAudit = await prisma.auditEvent.count({ where: { action: 'Data diekspor', entityCode: 'trend', actorId: auditor.id } });
    expect(afterAudit).toBe(beforeAudit + 1);
  });
});
