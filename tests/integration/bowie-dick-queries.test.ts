// Query baca untuk layar penanda Bowie-Dick, status uji harian, dan riwayat pemeliharaan (issue #39).
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { getDeviceMaintenanceHistory, getPlacesAdmin } from '@/server/admin-data';
import { prisma } from '@/server/db';
import type { Actor } from '@/server/identity';
import { saveDevice } from '@/server/master';
import { getBatchesData, getBowieDickData } from '@/server/pages';
import { fromFacilityLocal } from '@/server/time';
import { recordBowieDickTest, recordDeviceMaintenance, setDeviceStatus } from '@/server/workflow';
import { actorByUsername } from './helpers';

let admin: Actor;
let machine: Actor;

beforeAll(async () => {
  admin = await actorByUsername('latihan.admin');
  machine = await actorByUsername('latihan.mesin');
});

afterEach(() => {
  vi.useRealTimers();
});

function clockAt(local: string) {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(fromFacilityLocal(local, admin.timeZone));
}

async function deviceByCode(code: string) {
  return prisma.device.findFirstOrThrow({ where: { facilityId: admin.facilityId, code } });
}

describe('query status dan riwayat uji Bowie-Dick harian', () => {
  it('hanya menyertakan mesin uap aktif bertanda wajib dan mencerminkan hasil terakhir hari ini menurut zona fasilitas', async () => {
    await saveDevice(admin, { code: 'UAP-Q1', name: 'Autoklaf Query 1', method: 'STEAM', active: true, requiresBowieDick: true });
    await saveDevice(admin, { code: 'UAP-Q2', name: 'Autoklaf Tidak Wajib', method: 'STEAM', active: true, requiresBowieDick: false });
    await saveDevice(admin, { code: 'UAP-Q3', name: 'Autoklaf Nonaktif', method: 'STEAM', active: true, requiresBowieDick: true });
    const q3 = await deviceByCode('UAP-Q3');
    await saveDevice(admin, {
      id: q3.id,
      code: 'UAP-Q3',
      name: 'Autoklaf Nonaktif',
      method: 'STEAM',
      active: false,
      requiresBowieDick: true,
    });
    const q1 = await deviceByCode('UAP-Q1');

    clockAt('2026-12-03T07:00');
    const initial = await getBowieDickData(machine);
    const codes = initial.devices.map((item) => item.deviceCode);
    expect(codes).toContain('UAP-Q1');
    expect(codes).not.toContain('UAP-Q2');
    expect(codes).not.toContain('UAP-Q3');
    expect(codes).not.toContain('SR-01');
    expect(initial.devices.find((item) => item.deviceCode === 'UAP-Q1')).toMatchObject({
      todayStatus: 'MISSING',
      latestToday: null,
    });

    // Uji gagal pada 07.15 tercatat sebagai FAIL beserta catatan dan nama pelaku.
    clockAt('2026-12-03T07:15');
    await recordBowieDickTest(machine, { deviceId: q1.id, outcome: 'FAIL', note: 'Bagian tengah tidak seragam' });
    const afterFail = await getBowieDickData(machine);
    expect(afterFail.devices.find((item) => item.deviceCode === 'UAP-Q1')).toMatchObject({
      todayStatus: 'FAIL',
      latestToday: {
        outcome: 'FAIL',
        note: 'Bagian tengah tidak seragam',
        recordedByName: machine.name,
      },
    });

    // Uji ulang lulus pada 07.45 mengubah status hari ini menjadi PASS.
    clockAt('2026-12-03T07:45');
    await recordBowieDickTest(machine, { deviceId: q1.id, outcome: 'PASS', note: 'Uji ulang seragam' });
    const afterPass = await getBowieDickData(machine);
    expect(afterPass.devices.find((item) => item.deviceCode === 'UAP-Q1')).toMatchObject({
      todayStatus: 'PASS',
      latestToday: {
        outcome: 'PASS',
        note: 'Uji ulang seragam',
        recordedByName: machine.name,
      },
    });

    // Uji gagal lagi pada 08.10 mengembalikan status hari ini ke FAIL (sama dengan gerbang server).
    clockAt('2026-12-03T08:10');
    await recordBowieDickTest(machine, { deviceId: q1.id, outcome: 'FAIL', note: 'Kebocoran vakum terdeteksi' });
    const batches = await getBatchesData(machine);
    expect(batches.bowieDick.devices.find((item) => item.deviceCode === 'UAP-Q1')?.todayStatus).toBe('FAIL');

    // Uji ulang lulus pukul 23.50, lalu pergantian hari 00.10: status hari baru kembali MISSING, riwayat tetap ada.
    clockAt('2026-12-03T23:50');
    await recordBowieDickTest(machine, { deviceId: q1.id, outcome: 'PASS' });
    expect((await getBowieDickData(machine)).devices.find((item) => item.deviceCode === 'UAP-Q1')?.todayStatus).toBe('PASS');

    clockAt('2026-12-04T00:10');
    const nextDay = await getBowieDickData(machine);
    expect(nextDay.devices.find((item) => item.deviceCode === 'UAP-Q1')).toMatchObject({
      todayStatus: 'MISSING',
      latestToday: null,
    });
    expect(nextDay.history.filter((row) => row.deviceCode === 'UAP-Q1')).toHaveLength(4);

    // Uji yang dicatat mundur ke kemarin tidak membuka hari ini, tetapi tampil di riwayat dengan alasan.
    clockAt('2026-12-04T00:25');
    await recordBowieDickTest(machine, {
      deviceId: q1.id,
      outcome: 'PASS',
      occurredAt: fromFacilityLocal('2026-12-03T23:55', admin.timeZone),
      backdateReason: 'Sistem mati saat pergantian sif',
    });
    const afterBackdate = await getBowieDickData(machine);
    expect(afterBackdate.devices.find((item) => item.deviceCode === 'UAP-Q1')?.todayStatus).toBe('MISSING');
    expect(afterBackdate.history[0]).toMatchObject({
      deviceCode: 'UAP-Q1',
      outcome: 'PASS',
      backdateReason: 'Sistem mati saat pergantian sif',
      recordedByName: machine.name,
    });
  });
});

describe('query riwayat pemeliharaan dan status kualifikasi gangguan aktif', () => {
  it('melacak pemeliharaan gangguan saat ini dan mengosongkannya saat gangguan baru terjadi', async () => {
    await saveDevice(admin, { code: 'UAP-M1', name: 'Autoklaf Pemeliharaan 1', method: 'STEAM', active: true });
    const m1 = await deviceByCode('UAP-M1');

    clockAt('2026-12-05T08:00');
    await setDeviceStatus(admin, { deviceId: m1.id, status: 'OUT_OF_SERVICE', reason: 'Kebocoran seal pintu' });
    const outageOne = await getPlacesAdmin(admin);
    expect(outageOne.latestOutageMaintenance[m1.id]).toBeNull();

    clockAt('2026-12-05T09:00');
    await recordDeviceMaintenance(admin, {
      deviceId: m1.id,
      workDone: 'Penggantian seal pintu tahap 1',
      qualificationCycles: 2,
      qualificationOutcome: 'FAIL',
      note: 'Siklus kedua tekanan turun',
    });
    const afterFail = await getPlacesAdmin(admin);
    expect(afterFail.latestOutageMaintenance[m1.id]).toMatchObject({
      deviceCode: 'UAP-M1',
      qualificationCycles: 2,
      qualificationOutcome: 'FAIL',
      recordedByName: admin.name,
    });

    clockAt('2026-12-05T10:00');
    await recordDeviceMaintenance(admin, {
      deviceId: m1.id,
      workDone: 'Penyetelan engsel dan kalibrasi sensor',
      qualificationCycles: 3,
      qualificationOutcome: 'PASS',
    });
    const afterPass = await getPlacesAdmin(admin);
    expect(afterPass.latestOutageMaintenance[m1.id]).toMatchObject({
      deviceCode: 'UAP-M1',
      workDone: 'Penyetelan engsel dan kalibrasi sensor',
      qualificationCycles: 3,
      qualificationOutcome: 'PASS',
    });

    // Kembali layak pakai lalu rusak lagi: catatan gangguan lama tidak dihitung untuk gangguan baru.
    clockAt('2026-12-05T10:30');
    await setDeviceStatus(admin, { deviceId: m1.id, status: 'ACTIVE', reason: 'Kualifikasi ulang lulus' });
    clockAt('2026-12-05T14:00');
    await setDeviceStatus(admin, { deviceId: m1.id, status: 'OUT_OF_SERVICE', reason: 'Sensor suhu tidak terbaca' });

    const outageTwo = await getPlacesAdmin(admin);
    expect(outageTwo.latestOutageMaintenance[m1.id]).toBeNull();

    const history = await getDeviceMaintenanceHistory(admin);
    const m1History = history.filter((row) => row.deviceCode === 'UAP-M1');
    expect(m1History.map((row) => [row.qualificationCycles, row.qualificationOutcome, row.recordedByName])).toEqual([
      [3, 'PASS', admin.name],
      [2, 'FAIL', admin.name],
    ]);
  });
});
