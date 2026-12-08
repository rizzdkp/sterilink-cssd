// Tes integrasi peringatan paket segera kedaluwarsa (Issue #32 / PRD CSSD-07):
// pengaturan ambang di Master + audit, perilaku tanpa ambang, batas tepat N hari,
// N+1 hari, sudah kedaluwarsa, lintas zona waktu fasilitas, dan gerbang tetap ketat.
import { beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '@/server/db';
import type { Actor } from '@/server/identity';
import { saveFacility } from '@/server/master';
import { getExpiringSoonPackages, getExpiringSoonSummary, getStockData } from '@/server/pages';
import { facilityDaysCutoff, facilityDaysUntil } from '@/server/time';
import { DomainError, dispatchPackages } from '@/server/workflow';
import { actorByUsername } from './helpers';

let admin: Actor;
let warehouse: Actor;
let supervisor: Actor;

beforeAll(async () => {
  admin = await actorByUsername('latihan.admin');
  warehouse = await actorByUsername('latihan.distribusi');
  supervisor = await actorByUsername('latihan.supervisor');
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
async function createAvailablePackage(expiresAt: Date | null, extra: { blocked?: boolean; reservedRequestId?: string } = {}) {
  const facilityId = admin.facilityId;
  const set = await prisma.setTemplate.findFirstOrThrow({ where: { facilityId, code: 'SET-BEDAH-MAYOR' } });
  const shelf = await prisma.location.findFirstOrThrow({ where: { facilityId, code: 'RAK-A' } });
  const code = `PK-EXP-${String(seq++).padStart(3, '0')}`;
  return prisma.package.create({
    data: {
      facilityId,
      code,
      setTemplateId: set.id,
      locationId: shelf.id,
      qualityStatus: 'RELEASED',
      position: 'AVAILABLE',
      blocked: extra.blocked ?? false,
      reservedRequestId: extra.reservedRequestId ?? null,
      expiresAt,
    },
  });
}

describe('perhitungan hari di zona fasilitas (time.ts)', () => {
  it('menghitung selisih hari kalender dan batas ambang sesuai zona fasilitas', () => {
    // 2026-12-08 08:00 WIB = 2026-12-08T01:00:00Z
    const now = new Date('2026-12-08T01:00:00.000Z');
    const cutoffWib = facilityDaysCutoff(now, 7, 'Asia/Jakarta');
    // Hari ke-8 mulai 2026-12-16 00:00 WIB = 2026-12-15T17:00:00Z
    expect(cutoffWib.toISOString()).toBe('2026-12-15T17:00:00.000Z');

    // Tepat hari yang sama (2026-12-08 23:00 WIB) -> 0 hari.
    expect(facilityDaysUntil(new Date('2026-12-08T16:00:00.000Z'), now, 'Asia/Jakarta')).toBe(0);
    // 2026-12-15T16:00:00Z: 23:00 WIB (hari +7), 01:00 WIT 16 Des (hari +8).
    const crossTz = new Date('2026-12-15T16:00:00.000Z');
    expect(facilityDaysUntil(crossTz, now, 'Asia/Jakarta')).toBe(7);
    expect(facilityDaysUntil(crossTz, now, 'Asia/Jayapura')).toBe(8);
  });
});

describe('Master: ambang peringatan kedaluwarsa', () => {
  it('tanpa ambang tidak menebak nilai, dan validasi menolak angka tidak valid serta non-admin', async () => {
    const facility = await prisma.facility.findUniqueOrThrow({ where: { id: admin.facilityId } });
    expect(facility.expiryWarningDays).toBeNull();

    const empty = await getExpiringSoonPackages(warehouse);
    expect(empty.thresholdDays).toBeNull();
    expect(empty.packages).toEqual([]);

    const summary = await getExpiringSoonSummary(supervisor);
    expect(summary).toEqual({ thresholdDays: null, count: 0 });

    await rejects(saveFacility(warehouse, { name: facility.name, timeZone: facility.timeZone, expiryWarningDays: 7 }), 'CSSD_FORBIDDEN');
    await rejects(saveFacility(admin, { name: facility.name, timeZone: facility.timeZone, expiryWarningDays: 0 }), 'CSSD_VALIDATION');
    await rejects(saveFacility(admin, { name: facility.name, timeZone: facility.timeZone, expiryWarningDays: -5 }), 'CSSD_VALIDATION');
    await rejects(saveFacility(admin, { name: facility.name, timeZone: facility.timeZone, expiryWarningDays: 3.5 }), 'CSSD_VALIDATION');
    await rejects(saveFacility(admin, { name: facility.name, timeZone: facility.timeZone, expiryWarningDays: 4000 }), 'CSSD_VALIDATION');
  });

  it('mengubah dan mengosongkan ambang tersimpan di fasilitas dan tercatat di audit', async () => {
    const facility = await prisma.facility.findUniqueOrThrow({ where: { id: admin.facilityId } });
    await saveFacility(admin, { name: facility.name, timeZone: facility.timeZone, expiryWarningDays: 7 });
    expect((await prisma.facility.findUniqueOrThrow({ where: { id: admin.facilityId } })).expiryWarningDays).toBe(7);

    const latestAudit = await prisma.auditEvent.findFirstOrThrow({
      where: { facilityId: admin.facilityId, action: 'Fasilitas diubah' },
      orderBy: { occurredAt: 'desc' },
    });
    expect(latestAudit.detail).toContain('7 hari');

    await saveFacility(admin, { name: facility.name, timeZone: facility.timeZone, expiryWarningDays: null });
    expect((await prisma.facility.findUniqueOrThrow({ where: { id: admin.facilityId } })).expiryWarningDays).toBeNull();

    const clearedAudit = await prisma.auditEvent.findFirstOrThrow({
      where: { facilityId: admin.facilityId, action: 'Fasilitas diubah' },
      orderBy: { occurredAt: 'desc' },
    });
    expect(clearedAudit.detail).toContain('belum diatur');
  });
});

describe('query paket segera kedaluwarsa dan gerbang kedaluwarsa', () => {
  it('menyertakan tepat N hari, mengecualikan N+1 hari, sudah kedaluwarsa, dan mengikuti zona fasilitas', async () => {
    const facility = await prisma.facility.findUniqueOrThrow({ where: { id: admin.facilityId } });
    // Waktu acuan tetap jauh di masa depan agar terisolasi dari paket data latihan.
    const now = new Date('2028-06-10T01:00:00.000Z'); // 2028-06-10 08:00 WIB
    await saveFacility(admin, { name: facility.name, timeZone: 'Asia/Jakarta', expiryWarningDays: 5 });

    const alreadyExpired = await createAvailablePackage(new Date('2028-06-10T00:59:59.000Z')); // 07:59:59 WIB (sudah lewat)
    const expiresToday = await createAvailablePackage(new Date('2028-06-10T15:00:00.000Z')); // 22:00 WIB (hari ke-0)
    const inTwoDays = await createAvailablePackage(new Date('2028-06-12T05:00:00.000Z')); // 12 Jun 12:00 WIB (hari ke-2)
    const exactNDays = await createAvailablePackage(new Date('2028-06-15T16:59:00.000Z')); // 15 Jun 23:59 WIB (tepat 5 hari)
    const nPlusOneDays = await createAvailablePackage(new Date('2028-06-15T17:00:00.000Z')); // 16 Jun 00:00 WIB (6 hari = N+1)
    const blockedSoon = await createAvailablePackage(new Date('2028-06-11T05:00:00.000Z'), { blocked: true });
    const noExpiry = await createAvailablePackage(null);

    const result = await getExpiringSoonPackages(warehouse, now);
    expect(result.thresholdDays).toBe(5);
    expect(result.packages.map((item) => item.code)).toEqual([expiresToday.code, inTwoDays.code, exactNDays.code]);

    const summary = await getExpiringSoonSummary(supervisor, now);
    expect(summary).toEqual({ thresholdDays: 5, count: 3 });

    const stock = await getStockData(warehouse, now);
    expect(stock.expiryWarningDays).toBe(5);
    expect(stock.expiringSoon.map((item) => item.code)).toEqual([expiresToday.code, inTwoDays.code, exactNDays.code]);
    expect(stock.available.map((item) => item.code)).toContain(nPlusOneDays.code);
    expect(stock.available.map((item) => item.code)).toContain(noExpiry.code);
    expect(stock.available.map((item) => item.code)).not.toContain(alreadyExpired.code);
    expect(stock.available.map((item) => item.code)).not.toContain(blockedSoon.code);
    expect(stock.expired.map((item) => item.code)).toContain(alreadyExpired.code);

    // Zona waktu Asia/Jayapura (+09): 2028-06-15T16:59:00Z adalah 16 Jun 01:59 WIT (hari ke-6 = N+1) -> keluar ambang.
    const witActor: Actor = { ...supervisor, timeZone: 'Asia/Jayapura' };
    const witResult = await getExpiringSoonPackages(witActor, now);
    expect(witResult.packages.map((item) => item.code)).toEqual([expiresToday.code, inTwoDays.code]);

    // Gerbang distribusi tetap menolak paket yang sudah kedaluwarsa (tidak dilonggarkan).
    const expiredNow = await createAvailablePackage(new Date(Date.now() - 60_000));
    const unit = await prisma.unit.findFirstOrThrow({ where: { facilityId: admin.facilityId, code: 'OK' } });
    await rejects(dispatchPackages(warehouse, { destinationUnitId: unit.id, packageCodes: [expiredNow.code] }), 'CSSD_PACKAGE_UNAVAILABLE');
  });
});
