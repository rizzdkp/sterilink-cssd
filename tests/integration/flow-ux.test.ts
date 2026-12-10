// Alur kerja dengan isian seminimal mungkin: unit asal otomatis, tugas per peran,
// langkah berikutnya setelah aksi, dan pemenuhan permintaan dalam satu klik.
// Gerbang domain tetap diuji di workflow.test.ts; di sini hanya jalur pemudahnya.
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { prisma } from '@/server/db';
import type { Actor } from '@/server/identity';
import type * as identityModule from '@/server/identity';
import { getMyTasks, getReceivingData, getUnitManifestsData } from '@/server/pages';
import {
  completeCycle,
  createLoad,
  createPackage,
  createRequest,
  decideQuality,
  dispatchPackages,
  acknowledgePackage,
  receiveTray,
  recordCleaning,
  recordEvidence,
  recordInspection,
  recordUsage,
  startCycle,
} from '@/server/workflow';
import { actorByUsername, allGood, expectedOf } from './helpers';

const session = vi.hoisted(() => ({ actor: null as Actor | null }));
vi.mock('@/server/identity', async (original) => ({
  ...(await original<typeof identityModule>()),
  getActor: async () => session.actor,
}));
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));

const { createLoadAction, packAction, receiveTrayAction, reserveStockAction } = await import('@/server/actions');

const IDLE = { status: 'idle' as const, message: '', at: 0 };

let receiving: Actor;
let packing: Actor;
let machine: Actor;
let reviewer: Actor;
let warehouse: Actor;
let unitOk: Actor;
let auditor: Actor;

beforeAll(async () => {
  receiving = await actorByUsername('latihan.penerimaan');
  packing = await actorByUsername('latihan.pengemasan');
  machine = await actorByUsername('latihan.mesin');
  reviewer = await actorByUsername('latihan.reviewer');
  warehouse = await actorByUsername('latihan.distribusi');
  unitOk = await actorByUsername('latihan.unit.ok');
  auditor = await actorByUsername('latihan.auditor');
});

function form(entries: [string, string][]) {
  const data = new FormData();
  for (const [key, value] of entries) data.append(key, value);
  return data;
}

function as(actor: Actor) {
  session.actor = actor;
}

async function unitId(code: string) {
  return (await prisma.unit.findFirstOrThrow({ where: { facilityId: receiving.facilityId, code } })).id;
}

async function deviceId(code = 'UAP-01') {
  return (await prisma.device.findFirstOrThrow({ where: { facilityId: receiving.facilityId, code } })).id;
}

let trayCounter = 0;
async function newTray(unitCode: string) {
  const set = await prisma.setTemplate.findFirstOrThrow({ where: { facilityId: receiving.facilityId, code: 'SET-BEDAH-MAYOR' } });
  return prisma.tray.create({
    data: { facilityId: receiving.facilityId, code: `TR-UX${++trayCounter}`, setTemplateId: set.id, homeUnitId: await unitId(unitCode) },
  });
}

/** Tray baru sampai menjadi paket siap muat, diterima dengan unit asal eksplisit. */
async function packageFrom(trayCode: string, originUnitId: string, setTemplateId: string) {
  const created = await receiveTray(receiving, { trayCode, originUnitId, actualCount: await expectedOf(setTemplateId) });
  await recordCleaning(receiving, { caseCode: created.code, outcome: 'PASS', expectedVersion: 1 });
  await recordInspection(packing, { caseCode: created.code, lines: await allGood(created.code), expectedVersion: 2 });
  return (await createPackage(packing, { caseCode: created.code, materialLot: 'LOT-UX-01', expectedVersion: 3 })).code;
}

async function release(packageCodes: string[]) {
  const load = await createLoad(machine, { deviceId: await deviceId(), packageCodes });
  await startCycle(machine, { loadCode: load.code, expectedVersion: 1 });
  await completeCycle(machine, { loadCode: load.code, expectedVersion: 2 });
  for (const kind of ['PHYSICAL', 'CHEMICAL', 'BIOLOGICAL'] as const) {
    await recordEvidence(machine, { loadCode: load.code, kind, outcome: 'PASS', source: 'Catatan mesin' });
  }
  const version = (await prisma.load.findFirstOrThrow({ where: { code: load.code } })).version;
  await decideQuality(reviewer, { loadCode: load.code, decision: 'RELEASE', expectedVersion: version });
}

describe('penerimaan tanpa memilih unit asal', () => {
  it('unit asal diambil dari unit pemilik tray, lalu dari unit penerima paket terakhirnya', async () => {
    const tray = await newTray('VK');
    as(receiving);
    const first = await receiveTrayAction(
      IDLE,
      form([
        ['trayCode', tray.code.toLowerCase()],
        ['originUnitId', ''],
        ['actualCount', String(await expectedOf(tray.setTemplateId))],
      ]),
    );
    expect(first).toMatchObject({
      status: 'ok',
      message: expect.stringMatching(new RegExp(`^Tray ${tray.code} diterima sebagai kasus KS-\\d+, asal unit VK\\.$`)),
    });

    // Tray kedua milik VK dikirim ke OK dan dipakai di sana: penerimaan berikutnya tercatat dari OK.
    const other = await newTray('VK');
    const packageCode = await packageFrom(other.code, other.homeUnitId, other.setTemplateId);
    await release([packageCode]);
    const handover = await dispatchPackages(warehouse, { destinationUnitId: await unitId('OK'), packageCodes: [packageCode] });
    await acknowledgePackage(unitOk, { handoverCode: handover.code, packageCode, outcome: 'RECEIVED' });
    await recordUsage(unitOk, { handoverCode: handover.code, packageCode });

    const again = await receiveTray(receiving, {
      trayCode: other.code,
      originUnitId: '',
      actualCount: await expectedOf(other.setTemplateId),
    });
    expect(again.originUnit.code).toBe('OK');

    // Pilihan eksplisit operator tetap dipakai apa adanya.
    const third = await newTray('VK');
    const explicit = await receiveTray(receiving, {
      trayCode: third.code,
      originUnitId: await unitId('OK'),
      actualCount: await expectedOf(third.setTemplateId),
    });
    expect(explicit.originUnit.code).toBe('OK');
  });

  it('tray tidak dikenal tetap ditolak dengan pesan tray, bukan pesan unit', async () => {
    as(receiving);
    const result = await receiveTrayAction(
      IDLE,
      form([
        ['trayCode', 'TR-TIDAK-ADA'],
        ['originUnitId', ''],
        ['actualCount', '6'],
      ]),
    );
    expect(result).toMatchObject({ status: 'error', message: 'Tray TR-TIDAK-ADA tidak dikenal di fasilitas ini.' });
  });

  it('selisih jumlah tanpa catatan tetap ditolak walau unit asal otomatis', async () => {
    const tray = await newTray('OK');
    as(receiving);
    const result = await receiveTrayAction(
      IDLE,
      form([
        ['trayCode', tray.code],
        ['originUnitId', ''],
        ['actualCount', String((await expectedOf(tray.setTemplateId)) - 1)],
      ]),
    );
    expect(result).toMatchObject({ status: 'error', message: expect.stringContaining('berbeda dari harapan') });
  });
});

describe('langkah berikutnya setelah aksi', () => {
  it('membuat paket menawarkan cetak label; menyusun muatan membuka halaman batch', async () => {
    const tray = await newTray('OK');
    const created = await receiveTray(receiving, {
      trayCode: tray.code,
      originUnitId: '',
      actualCount: await expectedOf(tray.setTemplateId),
    });
    await recordCleaning(receiving, { caseCode: created.code, outcome: 'PASS', expectedVersion: 1 });
    await recordInspection(packing, { caseCode: created.code, lines: await allGood(created.code), expectedVersion: 2 });

    // Lot terakhir menjadi isian awal formulir kemas.
    expect((await getReceivingData(packing)).lastLot).not.toBe('');

    as(packing);
    const packed = await packAction(
      IDLE,
      form([
        ['caseCode', created.code],
        ['materialLot', 'LOT-UX-02'],
        ['version', '3'],
      ]),
    );
    const packageCode = /PK-\d+/.exec(packed.message)?.[0];
    expect(packed).toMatchObject({
      status: 'ok',
      next: { href: `/cssd/packages/${packageCode}/label`, label: `Cetak label ${packageCode}` },
    });
    expect((await getReceivingData(packing)).lastLot).toBe('LOT-UX-02');

    as(machine);
    const loaded = await createLoadAction(
      IDLE,
      form([
        ['deviceId', await deviceId()],
        ['packageCodes', packageCode!],
      ]),
    );
    const loadCode = /BT-\d+/.exec(loaded.message)?.[0];
    expect(loaded).toMatchObject({ status: 'ok', redirectTo: `/cssd/batches/${loadCode}` });
  });
});

describe('pemenuhan permintaan dalam satu klik', () => {
  it('reservasi dan kirim membuat serah terima dan menandai permintaan terpenuhi', async () => {
    const tray = await newTray('OK');
    const packageCode = await packageFrom(tray.code, tray.homeUnitId, tray.setTemplateId);
    await release([packageCode]);
    const request = await createRequest(unitOk, {
      setTemplateId: tray.setTemplateId,
      quantity: 1,
      priority: 'ROUTINE',
      neededBy: new Date(Date.now() + 3_600_000),
    });

    as(warehouse);
    const result = await reserveStockAction(
      IDLE,
      form([
        ['requestCode', request.code],
        ['version', String(request.version)],
        ['destinationUnitId', await unitId('OK')],
        ['packageCodes', packageCode],
        ['then', 'dispatch'],
      ]),
    );
    expect(result).toMatchObject({ status: 'ok', redirectTo: '/cssd/requests' });
    expect(result.message).toMatch(new RegExp(`^1 paket untuk ${request.code} dikirim sebagai serah terima ST-\\d+\\.`));

    const after = await prisma.unitRequest.findFirstOrThrow({ where: { code: request.code } });
    expect(after).toMatchObject({ status: 'FULFILLED', fulfilled: 1 });
    const pack = await prisma.package.findFirstOrThrow({ where: { code: packageCode } });
    expect(pack).toMatchObject({ position: 'DISPATCHED', reservedRequestId: null });
  });

  it('tanpa pilihan kirim, aksi hanya mereservasi', async () => {
    const tray = await newTray('OK');
    const packageCode = await packageFrom(tray.code, tray.homeUnitId, tray.setTemplateId);
    await release([packageCode]);
    const request = await createRequest(unitOk, {
      setTemplateId: tray.setTemplateId,
      quantity: 1,
      priority: 'ROUTINE',
      neededBy: new Date(Date.now() + 3_600_000),
    });

    as(warehouse);
    const result = await reserveStockAction(
      IDLE,
      form([
        ['requestCode', request.code],
        ['version', String(request.version)],
        ['destinationUnitId', await unitId('OK')],
        ['packageCodes', packageCode],
      ]),
    );
    expect(result).toMatchObject({ status: 'ok', message: `1 paket direservasi untuk ${request.code}.` });
    expect(result.redirectTo).toBeUndefined();
    expect((await prisma.package.findFirstOrThrow({ where: { code: packageCode } })).position).toBe('AVAILABLE');
  });

  it('paket yang belum dilepas tidak bisa dikirim lewat jalan pintas ini', async () => {
    const tray = await newTray('OK');
    const packageCode = await packageFrom(tray.code, tray.homeUnitId, tray.setTemplateId);
    const request = await createRequest(unitOk, {
      setTemplateId: tray.setTemplateId,
      quantity: 1,
      priority: 'ROUTINE',
      neededBy: new Date(Date.now() + 3_600_000),
    });

    as(warehouse);
    const result = await reserveStockAction(
      IDLE,
      form([
        ['requestCode', request.code],
        ['version', String(request.version)],
        ['destinationUnitId', await unitId('OK')],
        ['packageCodes', packageCode],
        ['then', 'dispatch'],
      ]),
    );
    expect(result.status).toBe('error');
    expect((await prisma.package.findFirstOrThrow({ where: { code: packageCode } })).position).toBe('CSSD');
    expect(await prisma.handover.count({ where: { lines: { some: { package: { code: packageCode } } } } })).toBe(0);
  });
});

describe('tugas per peran', () => {
  it('hitungan mengikuti data dan setiap tugas menunjuk layar kerjanya', async () => {
    const count = async (actor: Actor, label: string) => (await getMyTasks(actor)).find((task) => task.label === label)?.count;
    const beforeClean = await count(receiving, 'tray menunggu dekontaminasi');
    const beforeInspect = await count(packing, 'tray menunggu inspeksi');

    const tray = await newTray('OK');
    const created = await receiveTray(receiving, {
      trayCode: tray.code,
      originUnitId: '',
      actualCount: await expectedOf(tray.setTemplateId),
    });
    expect(await count(receiving, 'tray menunggu dekontaminasi')).toBe(beforeClean! + 1);

    await recordCleaning(receiving, { caseCode: created.code, outcome: 'PASS', expectedVersion: 1 });
    expect(await count(receiving, 'tray menunggu dekontaminasi')).toBe(beforeClean);
    expect(await count(packing, 'tray menunggu inspeksi')).toBe(beforeInspect! + 1);

    const tasks = [
      ...(await getMyTasks(receiving)),
      ...(await getMyTasks(packing)),
      ...(await getMyTasks(machine)),
      ...(await getMyTasks(warehouse)),
    ];
    expect(tasks.every((task) => task.href.startsWith('/cssd'))).toBe(true);
    const beforeRequests = await count(warehouse, 'permintaan unit menunggu dipenuhi');
    await createRequest(unitOk, {
      setTemplateId: tray.setTemplateId,
      quantity: 1,
      priority: 'ROUTINE',
      neededBy: new Date(Date.now() + 3_600_000),
    });
    expect(await count(warehouse, 'permintaan unit menunggu dipenuhi')).toBe(beforeRequests! + 1);

    // Reviewer bekerja dari antrean; auditor tidak punya tugas mengubah.
    expect(await getMyTasks(reviewer)).toEqual([]);
    expect(await getMyTasks(auditor)).toEqual([]);
  });

  it('daftar tray unit membawa jumlah komponen dari isi set sebagai isian awal', async () => {
    const tray = await newTray('OK');
    const listed = (await getUnitManifestsData(unitOk)).trays.find((item) => item.code === tray.code);
    expect(listed?.expectedCount).toBe(await expectedOf(tray.setTemplateId));
  });
});
