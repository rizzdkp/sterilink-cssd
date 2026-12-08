// Tes integrasi laporan ketepatan waktu permintaan unit (Issue #34 / PRD CSSD-10, CSSD-02):
// tepat waktu (termasuk tepat neededBy dan 2 tahap pengiriman), terlambat (lewat neededBy,
// terbuka lewat waktu, terpenuhi sebagian lewat waktu), dibatalkan (di luar penyebut),
// rincian per unit dengan pembilang/penyebut, batas periode zona fasilitas, hak akses dan ekspor CSV.
import { beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '@/server/db';
import type { Actor } from '@/server/identity';
import { buildExport, getReport, getRequestTimeliness, resolvePeriod } from '@/server/reports';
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
async function seedRequest(params: {
  unitCode: string;
  quantity: number;
  fulfilled: number;
  status: 'OPEN' | 'PARTIAL' | 'FULFILLED' | 'CANCELLED';
  neededBy: Date;
  dispatchedAt?: Date[];
}) {
  const facilityId = supervisor.facilityId;
  const unit = await prisma.unit.findFirstOrThrow({ where: { facilityId, code: params.unitCode } });
  const set = await prisma.setTemplate.findFirstOrThrow({ where: { facilityId, code: 'SET-BEDAH-MAYOR' } });
  const tag = `TW-${String(seq++).padStart(3, '0')}`;

  const request = await prisma.unitRequest.create({
    data: {
      facilityId,
      code: `RQ-${tag}`,
      unitId: unit.id,
      setTemplateId: set.id,
      quantity: params.quantity,
      fulfilled: params.fulfilled,
      priority: 'URGENT',
      neededBy: params.neededBy,
      status: params.status,
      requestedBy: supervisor.id,
    },
  });

  for (const [index, at] of (params.dispatchedAt ?? []).entries()) {
    const pack = await prisma.package.create({
      data: {
        facilityId,
        code: `PK-${tag}-${index + 1}`,
        setTemplateId: set.id,
        qualityStatus: 'RELEASED',
        position: 'DISPATCHED',
        destinationUnitId: unit.id,
      },
    });
    await prisma.handover.create({
      data: {
        facilityId,
        code: `ST-${tag}-${index + 1}`,
        destinationUnitId: unit.id,
        requestId: request.id,
        dispatchedBy: supervisor.id,
        dispatchedAt: at,
        lines: { create: [{ packageId: pack.id }] },
      },
    });
  }

  return request;
}

describe('laporan ketepatan waktu permintaan unit (Issue #34)', () => {
  it('menghitung tepat waktu, terlambat, terpenuhi sebagian, dibatalkan, dan rincian per unit dengan pembilang/penyebut', async () => {
    // Tahun 2025 terisolasi dari data latihan (2026).
    const now = new Date('2025-07-20T05:00:00.000Z');
    const period = resolvePeriod('Asia/Jakarta', '2025-07-01', '2025-07-31');

    // 1. OK: terpenuhi dalam 2 tahap, pengiriman terakhir TEPAT sama dengan neededBy -> TEPAT WAKTU.
    const okOnTime = await seedRequest({
      unitCode: 'OK',
      quantity: 2,
      fulfilled: 2,
      status: 'FULFILLED',
      neededBy: new Date('2025-07-10T04:00:00.000Z'),
      dispatchedAt: [new Date('2025-07-10T02:00:00.000Z'), new Date('2025-07-10T04:00:00.000Z')],
    });

    // 2. OK: terpenuhi penuh tetapi pengiriman terakhir lewat neededBy -> TERLAMBAT.
    const okLateFulfilled = await seedRequest({
      unitCode: 'OK',
      quantity: 2,
      fulfilled: 2,
      status: 'FULFILLED',
      neededBy: new Date('2025-07-11T04:00:00.000Z'),
      dispatchedAt: [new Date('2025-07-11T03:00:00.000Z'), new Date('2025-07-11T04:01:00.000Z')],
    });

    // 3. OK: terpenuhi sebagian (1 dari 2) dan neededBy sudah lewat -> TERLAMBAT.
    const okPartialLate = await seedRequest({
      unitCode: 'OK',
      quantity: 2,
      fulfilled: 1,
      status: 'PARTIAL',
      neededBy: new Date('2025-07-12T04:00:00.000Z'),
      dispatchedAt: [new Date('2025-07-12T03:00:00.000Z')],
    });

    // 4. OK: dibatalkan -> TIDAK masuk penyebut maupun pembilang.
    const okCancelled = await seedRequest({
      unitCode: 'OK',
      quantity: 1,
      fulfilled: 0,
      status: 'CANCELLED',
      neededBy: new Date('2025-07-13T04:00:00.000Z'),
    });

    // 5. VK: terpenuhi sebelum neededBy -> TEPAT WAKTU.
    await seedRequest({
      unitCode: 'VK',
      quantity: 1,
      fulfilled: 1,
      status: 'FULFILLED',
      neededBy: new Date('2025-07-14T04:00:00.000Z'),
      dispatchedAt: [new Date('2025-07-14T03:30:00.000Z')],
    });

    // 6. VK: masih OPEN dan neededBy sudah lewat -> TERLAMBAT.
    await seedRequest({
      unitCode: 'VK',
      quantity: 1,
      fulfilled: 0,
      status: 'OPEN',
      neededBy: new Date('2025-07-15T04:00:00.000Z'),
    });

    const result = await getRequestTimeliness(supervisor, period, now);
    expect(result.overall).toEqual({ numerator: 2, denominator: 5 });
    expect(result.late).toBe(3);
    expect(result.pending).toBe(0);
    expect(result.cancelled).toBe(1);

    const okRow = result.byUnit.find((row) => row.unit === 'OK');
    const vkRow = result.byUnit.find((row) => row.unit === 'VK');
    expect(okRow?.ratio).toEqual({ numerator: 1, denominator: 3 });
    expect(okRow?.late).toBe(2);
    expect(vkRow?.ratio).toEqual({ numerator: 1, denominator: 2 });
    expect(vkRow?.late).toBe(1);

    // getReport menyertakan indikator ketepatan waktu yang konsisten.
    const fullReport = await getReport(supervisor, period, now);
    expect(fullReport.timeliness.overall).toEqual({ numerator: 2, denominator: 5 });

    // Ekspor CSV memakai izin report:read, menulis audit, dan hanya memuat permintaan penyebut (tidak dibatalkan).
    await rejects(getRequestTimeliness(machine, period, now), 'CSSD_FORBIDDEN');
    await rejects(buildExport(machine, 'timeliness', period), 'CSSD_FORBIDDEN');

    const beforeAudit = await prisma.auditEvent.count({
      where: { action: 'Data diekspor', entityCode: 'timeliness', actorId: auditor.id },
    });
    const exported = await buildExport(auditor, 'timeliness', period);
    expect(exported.filename).toBe('cssd-timeliness-2025-07-01-2025-07-31.csv');
    expect(exported.rows).toBe(5);
    expect(exported.csv.startsWith('\uFEFFpermintaan,unit,set')).toBe(true);
    expect(exported.csv).toContain(okOnTime.code);
    expect(exported.csv).toContain(okLateFulfilled.code);
    expect(exported.csv).toContain(okPartialLate.code);
    expect(exported.csv).not.toContain(okCancelled.code);
    expect(exported.csv).toContain('Tepat waktu');
    expect(exported.csv).toContain('Terlambat');

    const afterAudit = await prisma.auditEvent.count({
      where: { action: 'Data diekspor', entityCode: 'timeliness', actorId: auditor.id },
    });
    expect(afterAudit).toBe(beforeAudit + 1);
  });

  it('memisahkan batas periode neededBy sesuai zona waktu fasilitas (WIB vs WIT)', async () => {
    // 2025-08-31T16:30:00Z:
    //   - Asia/Jakarta (+07): 2025-08-31 23:30 WIB -> masuk Agustus 2025
    //   - Asia/Jayapura (+09): 2025-09-01 01:30 WIT -> masuk September 2025
    const boundaryNeededBy = new Date('2025-08-31T16:30:00.000Z');
    await seedRequest({
      unitCode: 'OK',
      quantity: 1,
      fulfilled: 1,
      status: 'FULFILLED',
      neededBy: boundaryNeededBy,
      dispatchedAt: [new Date('2025-08-31T16:00:00.000Z')],
    });

    const now = new Date('2025-09-10T00:00:00.000Z');
    const augWib = await getRequestTimeliness(supervisor, resolvePeriod('Asia/Jakarta', '2025-08-01', '2025-08-31'), now);
    const sepWib = await getRequestTimeliness(supervisor, resolvePeriod('Asia/Jakarta', '2025-09-01', '2025-09-30'), now);
    expect(augWib.overall).toEqual({ numerator: 1, denominator: 1 });
    expect(sepWib.overall).toEqual({ numerator: 0, denominator: 0 });

    const witActor: Actor = { ...supervisor, timeZone: 'Asia/Jayapura' };
    const augWit = await getRequestTimeliness(witActor, resolvePeriod('Asia/Jayapura', '2025-08-01', '2025-08-31'), now);
    const sepWit = await getRequestTimeliness(witActor, resolvePeriod('Asia/Jayapura', '2025-09-01', '2025-09-30'), now);
    expect(augWit.overall).toEqual({ numerator: 0, denominator: 0 });
    expect(sepWit.overall).toEqual({ numerator: 1, denominator: 1 });
  });
});
