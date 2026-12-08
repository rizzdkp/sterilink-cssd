// Uji Bowie-Dick harian dan log pemeliharaan mesin (issue #36, PRD CSSD-01 dan CSSD-05).
// Mesin yang ditandai wajib oleh rumah sakit tidak bisa memulai siklus tanpa uji lulus
// pada hari fasilitas itu; mesin yang kembali dari tidak layak pakai wajib punya catatan
// pemeliharaan dan kualifikasi ulang yang lulus.
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { prisma } from '@/server/db';
import type { Actor } from '@/server/identity';
import type * as identityModule from '@/server/identity';
import { saveDevice } from '@/server/master';
import { fromFacilityLocal } from '@/server/time';
import {
  DomainError,
  createLoad,
  createPackage,
  receiveTray,
  recordBowieDickTest,
  recordCleaning,
  recordDeviceMaintenance,
  recordInspection,
  setDeviceStatus,
  startCycle,
} from '@/server/workflow';
import { actorByUsername, allGood, expectedOf } from './helpers';

// Action membaca sesi dari cookie; di tes, sesi diganti pelaku yang ditentukan.
const session = vi.hoisted(() => ({ actor: null as Actor | null }));
vi.mock('@/server/identity', async (original) => ({
  ...(await original<typeof identityModule>()),
  getActor: async () => session.actor,
}));
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));

const { bowieDickAction, deviceMaintenanceAction, saveDeviceAction } = await import('@/server/actions');
const IDLE = { status: 'idle' as const, message: '', at: 0 };
function form(entries: Record<string, string>) {
  const data = new FormData();
  for (const [key, value] of Object.entries(entries)) data.append(key, value);
  return data;
}

let receiving: Actor;
let packing: Actor;
let machine: Actor;
let admin: Actor;

beforeAll(async () => {
  receiving = await actorByUsername('latihan.penerimaan');
  packing = await actorByUsername('latihan.pengemasan');
  machine = await actorByUsername('latihan.mesin');
  admin = await actorByUsername('latihan.admin');
});

afterEach(() => {
  vi.useRealTimers();
});

async function rejects(promise: Promise<unknown>, code: DomainError['code'], message?: RegExp) {
  const error = await promise.then(
    () => null,
    (caught: unknown) => caught,
  );
  expect(error).toBeInstanceOf(DomainError);
  expect((error as DomainError).code).toBe(code);
  if (message) expect((error as DomainError).message).toMatch(message);
}

async function device(code: string) {
  return prisma.device.findFirstOrThrow({ where: { facilityId: admin.facilityId, code } });
}

let trayCounter = 0;
/** Tray baru sampai menjadi paket siap muat. */
async function readyPackage(): Promise<string> {
  const set = await prisma.setTemplate.findFirstOrThrow({ where: { facilityId: admin.facilityId, code: 'SET-BEDAH-MAYOR' } });
  const unit = await prisma.unit.findFirstOrThrow({ where: { facilityId: admin.facilityId, code: 'OK' } });
  const tray = await prisma.tray.create({
    data: { facilityId: admin.facilityId, code: `TR-BD${++trayCounter}`, setTemplateId: set.id, homeUnitId: unit.id },
  });
  const created = await receiveTray(receiving, { trayCode: tray.code, originUnitId: unit.id, actualCount: await expectedOf(set.id) });
  await recordCleaning(receiving, { caseCode: created.code, outcome: 'PASS', expectedVersion: 1 });
  await recordInspection(packing, { caseCode: created.code, lines: await allGood(created.code), expectedVersion: 2 });
  return (await createPackage(packing, { caseCode: created.code, materialLot: 'LOT-BD-01', expectedVersion: 3 })).code;
}

/** Susun muatan satu paket di mesin ini lalu coba mulai siklusnya. */
async function startOn(deviceCode: string) {
  const load = await createLoad(machine, { deviceId: (await device(deviceCode)).id, packageCodes: [await readyPackage()] });
  return startCycle(machine, { loadCode: load.code, expectedVersion: 1 });
}

/** Bekukan jam pada waktu lokal fasilitas, tanpa memalsukan timer (Prisma tetap berjalan). */
function clockAt(local: string) {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(fromFacilityLocal(local, admin.timeZone));
}

describe('penanda wajib uji Bowie-Dick di Master mesin', () => {
  it('diisi rumah sakit, hanya untuk mesin uap, dan tidak hilang saat mesin diubah tanpa isian itu', async () => {
    await saveDevice(admin, { code: 'UAP-BD1', name: 'Autoklaf Bowie-Dick 1', method: 'STEAM', active: true, requiresBowieDick: true });
    await saveDevice(admin, { code: 'UAP-BD2', name: 'Autoklaf tanpa penanda', method: 'STEAM', active: true });
    expect((await device('UAP-BD1')).requiresBowieDick).toBe(true);
    // Tanpa isian: bawaan tidak wajib, sama seperti sebelum fitur ini.
    expect((await device('UAP-BD2')).requiresBowieDick).toBe(false);

    // Mengubah nama tanpa menyebut penanda tidak menghapusnya.
    const bd1 = await device('UAP-BD1');
    await saveDevice(admin, { id: bd1.id, code: 'UAP-BD1', name: 'Autoklaf BD satu', method: 'STEAM', active: true });
    expect((await device('UAP-BD1')).requiresBowieDick).toBe(true);

    await rejects(
      saveDevice(admin, { code: 'PLS-BD', name: 'Plasma', method: 'LOW_TEMP', active: true, requiresBowieDick: true }),
      'CSSD_VALIDATION',
      /uap/,
    );
    await rejects(
      saveDevice(admin, { id: bd1.id, code: 'UAP-BD1', name: 'Autoklaf BD satu', method: 'LOW_TEMP', active: true }),
      'CSSD_VALIDATION',
    );

    const trail = await prisma.auditEvent.findFirstOrThrow({
      where: { facilityId: admin.facilityId, entityCode: 'UAP-BD1', action: 'Mesin ditambahkan' },
    });
    expect(trail.detail).toContain('wajib uji Bowie-Dick harian');
  });
});

describe('gerbang uji Bowie-Dick saat memulai siklus', () => {
  it('mesin wajib tanpa uji hari ini ditolak, uji gagal tetap ditolak, uji lulus diterima', async () => {
    await rejects(startOn('UAP-BD1'), 'CSSD_DEVICE_UNAVAILABLE', /Bowie-Dick/);

    const bd1 = (await device('UAP-BD1')).id;
    // Hanya petugas mesin atau reviewer yang mencatat uji.
    await rejects(recordBowieDickTest(receiving, { deviceId: bd1, outcome: 'PASS' }), 'CSSD_FORBIDDEN');
    // Uji gagal wajib disertai catatan.
    await rejects(recordBowieDickTest(machine, { deviceId: bd1, outcome: 'FAIL' }), 'CSSD_VALIDATION');
    await recordBowieDickTest(machine, { deviceId: bd1, outcome: 'FAIL', note: 'Pola indikator tidak seragam di tengah' });
    await rejects(startOn('UAP-BD1'), 'CSSD_DEVICE_UNAVAILABLE', /gagal/);

    await recordBowieDickTest(machine, { deviceId: bd1, outcome: 'PASS' });
    await startOn('UAP-BD1');

    // Uji gagal berikutnya mengunci mesin lagi sampai ada uji lulus baru.
    await recordBowieDickTest(machine, { deviceId: bd1, outcome: 'FAIL', note: 'Ulang setelah servis pompa vakum' });
    await rejects(startOn('UAP-BD1'), 'CSSD_DEVICE_UNAVAILABLE', /gagal/);
    await recordBowieDickTest(machine, { deviceId: bd1, outcome: 'PASS', note: 'Uji ulang lulus' });
    await startOn('UAP-BD1');

    const trail = await prisma.auditEvent.findMany({
      where: { facilityId: admin.facilityId, entityCode: 'UAP-BD1', action: 'Uji Bowie-Dick dicatat' },
      orderBy: { occurredAt: 'asc' },
    });
    expect(trail).toHaveLength(4);
    expect(trail[0]?.detail).toContain('Gagal');
  });

  it('mesin tanpa penanda wajib berperilaku seperti sekarang, dan mesin suhu rendah tidak diuji Bowie-Dick', async () => {
    await startOn('UAP-BD2');
    await rejects(recordBowieDickTest(machine, { deviceId: (await device('SR-01')).id, outcome: 'PASS' }), 'CSSD_VALIDATION', /uap/);
  });

  it('uji kemarin tidak berlaku hari ini menurut zona fasilitas', async () => {
    await saveDevice(admin, { code: 'UAP-BD3', name: 'Autoklaf pergantian hari', method: 'STEAM', active: true, requiresBowieDick: true });
    const bd3 = (await device('UAP-BD3')).id;

    // 23.50 waktu fasilitas: uji lulus, siklus boleh dimulai.
    clockAt('2026-12-01T23:50');
    await recordBowieDickTest(machine, { deviceId: bd3, outcome: 'PASS' });
    clockAt('2026-12-01T23:55');
    await startOn('UAP-BD3');

    // 00.10 hari berikutnya di zona fasilitas: uji semalam tidak berlaku lagi.
    clockAt('2026-12-02T00:10');
    await rejects(startOn('UAP-BD3'), 'CSSD_DEVICE_UNAVAILABLE', /hari ini/);

    // Uji yang dicatat mundur ke kemarin juga tidak membuka hari ini.
    clockAt('2026-12-02T00:20');
    await recordBowieDickTest(machine, {
      deviceId: bd3,
      outcome: 'PASS',
      occurredAt: fromFacilityLocal('2026-12-01T23:58', admin.timeZone),
      backdateReason: 'Lupa dicatat sebelum pergantian sif',
    });
    await rejects(startOn('UAP-BD3'), 'CSSD_DEVICE_UNAVAILABLE', /hari ini/);

    clockAt('2026-12-02T06:30');
    await recordBowieDickTest(machine, { deviceId: bd3, outcome: 'PASS' });
    clockAt('2026-12-02T06:40');
    await startOn('UAP-BD3');
  });
});

describe('pemeliharaan dan kualifikasi ulang mesin', () => {
  it('mesin dari tidak layak pakai tidak bisa aktif tanpa catatan pemeliharaan dan kualifikasi lulus', async () => {
    const bd2 = (await device('UAP-BD2')).id;
    // Pemeliharaan dicatat untuk mesin yang sedang tidak layak pakai.
    await rejects(
      recordDeviceMaintenance(admin, {
        deviceId: bd2,
        workDone: 'Ganti gasket pintu',
        qualificationCycles: 3,
        qualificationOutcome: 'PASS',
      }),
      'CSSD_INVALID_STATE',
    );

    await setDeviceStatus(admin, { deviceId: bd2, status: 'OUT_OF_SERVICE', reason: 'Kebocoran pintu' });
    await rejects(
      setDeviceStatus(admin, { deviceId: bd2, status: 'ACTIVE', reason: 'Sudah diperbaiki' }),
      'CSSD_INVALID_STATE',
      /pemeliharaan/,
    );

    await rejects(
      recordDeviceMaintenance(machine, {
        deviceId: bd2,
        workDone: 'Ganti gasket pintu',
        qualificationCycles: 3,
        qualificationOutcome: 'PASS',
      }),
      'CSSD_FORBIDDEN',
    );
    await rejects(
      recordDeviceMaintenance(admin, { deviceId: bd2, workDone: '', qualificationCycles: 3, qualificationOutcome: 'PASS' }),
      'CSSD_VALIDATION',
    );
    await rejects(
      recordDeviceMaintenance(admin, {
        deviceId: bd2,
        workDone: 'Ganti gasket pintu',
        qualificationCycles: 0,
        qualificationOutcome: 'PASS',
      }),
      'CSSD_VALIDATION',
    );

    // Kualifikasi gagal tercatat, tetapi mesin tetap tidak bisa diaktifkan.
    await recordDeviceMaintenance(admin, {
      deviceId: bd2,
      workDone: 'Ganti gasket pintu',
      qualificationCycles: 3,
      qualificationOutcome: 'FAIL',
      note: 'Siklus kedua gagal uji kebocoran',
    });
    await rejects(setDeviceStatus(admin, { deviceId: bd2, status: 'ACTIVE', reason: 'Coba aktifkan' }), 'CSSD_INVALID_STATE', /gagal/);

    await recordDeviceMaintenance(admin, {
      deviceId: bd2,
      workDone: 'Ganti gasket pintu dan kalibrasi sensor tekanan',
      qualificationCycles: 3,
      qualificationOutcome: 'PASS',
    });
    await setDeviceStatus(admin, { deviceId: bd2, status: 'ACTIVE', reason: 'Kualifikasi ulang lulus' });
    expect((await device('UAP-BD2')).status).toBe('ACTIVE');

    // Kerusakan berikutnya butuh catatan baru: pemeliharaan lama tidak berlaku lagi.
    await setDeviceStatus(admin, { deviceId: bd2, status: 'OUT_OF_SERVICE', reason: 'Sensor suhu error' });
    await rejects(
      setDeviceStatus(admin, { deviceId: bd2, status: 'ACTIVE', reason: 'Sudah normal' }),
      'CSSD_INVALID_STATE',
      /pemeliharaan/,
    );

    const logs = await prisma.deviceMaintenance.findMany({ where: { deviceId: bd2 }, orderBy: { recordedAt: 'asc' } });
    expect(logs.map((item) => [item.qualificationCycles, item.qualificationOutcome])).toEqual([
      [3, 'FAIL'],
      [3, 'PASS'],
    ]);
    const trail = await prisma.auditEvent.findMany({
      where: { facilityId: admin.facilityId, entityCode: 'UAP-BD2', action: 'Pemeliharaan mesin dicatat' },
    });
    expect(trail).toHaveLength(2);
  });
});

describe('Server Action mesin untuk layar', () => {
  it('penanda hanya berubah bila form memuatnya, dan uji serta pemeliharaan tercatat lewat form', async () => {
    session.actor = admin;
    const bd1 = await device('UAP-BD1');
    // Form lama tanpa isian penanda tidak mematikan gerbang.
    expect(
      await saveDeviceAction(IDLE, form({ id: bd1.id, code: 'UAP-BD1', name: 'Autoklaf BD satu', method: 'STEAM', active: 'on' })),
    ).toMatchObject({
      status: 'ok',
    });
    expect((await device('UAP-BD1')).requiresBowieDick).toBe(true);
    await saveDeviceAction(
      IDLE,
      form({ id: bd1.id, code: 'UAP-BD1', name: 'Autoklaf BD satu', method: 'STEAM', active: 'on', requiresBowieDick: 'false' }),
    );
    expect((await device('UAP-BD1')).requiresBowieDick).toBe(false);
    await saveDeviceAction(
      IDLE,
      form({ id: bd1.id, code: 'UAP-BD1', name: 'Autoklaf BD satu', method: 'STEAM', active: 'on', requiresBowieDick: 'true' }),
    );
    expect((await device('UAP-BD1')).requiresBowieDick).toBe(true);

    session.actor = machine;
    expect(await bowieDickAction(IDLE, form({ deviceId: bd1.id, outcome: 'FAIL' }))).toMatchObject({
      status: 'error',
      message: expect.stringContaining('catatan'),
    });
    expect(await bowieDickAction(IDLE, form({ deviceId: bd1.id, outcome: 'PASS' }))).toMatchObject({
      status: 'ok',
      message: 'Uji Bowie-Dick lulus dicatat. Mesin boleh memulai siklus hari ini.',
    });

    session.actor = admin;
    const bd2 = await device('UAP-BD2');
    expect(
      await deviceMaintenanceAction(
        IDLE,
        form({ deviceId: bd2.id, workDone: 'Ganti sensor suhu', qualificationCycles: '3', qualificationOutcome: 'PASS' }),
      ),
    ).toMatchObject({ status: 'ok', message: expect.stringContaining('bisa ditandai layak pakai') });
    expect(
      await deviceMaintenanceAction(
        IDLE,
        form({ deviceId: bd2.id, workDone: 'Ganti sensor suhu', qualificationCycles: 'tiga', qualificationOutcome: 'PASS' }),
      ),
    ).toMatchObject({ status: 'error', message: expect.stringContaining('siklus kualifikasi') });
  });
});
