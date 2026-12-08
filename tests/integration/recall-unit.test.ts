// Tes integrasi notifikasi & konfirmasi recall untuk unit (Issue #33 / PRD CSSD-09):
// isolasi lintas unit, kapabilitas recall:ack, expectedVersion, audit, tampilan CSSD,
// dan jaminan paket tetap terblokir serta recall tetap terbuka sampai supervisor menutup dengan CAPA.
import { beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '@/server/db';
import { can, type Actor } from '@/server/identity';
import { getAttention, getRecall, getUnitOpenRecalls, getUnitPendingRecallCount } from '@/server/pages';
import {
  DomainError,
  acknowledgePackage,
  acknowledgeRecallItem,
  closeRecall,
  completeCycle,
  createLoad,
  createPackage,
  decideQuality,
  dispatchPackages,
  openRecall,
  receiveTray,
  recordCleaning,
  recordEvidence,
  recordInspection,
  recordUsage,
  startCycle,
  updateRecallItem,
} from '@/server/workflow';
import { actorByUsername, allGood, expectedOf } from './helpers';

let receiving: Actor;
let packing: Actor;
let machine: Actor;
let reviewer: Actor;
let warehouse: Actor;
let unitOk: Actor;
let unitVk: Actor;
let supervisor: Actor;
let admin: Actor;

beforeAll(async () => {
  receiving = await actorByUsername('latihan.penerimaan');
  packing = await actorByUsername('latihan.pengemasan');
  machine = await actorByUsername('latihan.mesin');
  reviewer = await actorByUsername('latihan.reviewer');
  warehouse = await actorByUsername('latihan.distribusi');
  unitOk = await actorByUsername('latihan.unit.ok');
  unitVk = await actorByUsername('latihan.unit.vk');
  supervisor = await actorByUsername('latihan.supervisor');
  admin = await actorByUsername('latihan.admin');
});

async function rejects(promise: Promise<unknown>, code: DomainError['code']) {
  const error = await promise.then(
    () => null,
    (caught: unknown) => caught,
  );
  expect(error).toBeInstanceOf(DomainError);
  expect((error as DomainError).code).toBe(code);
}

let traySeq = 700;
async function releasedBatch(count: number) {
  const set = await prisma.setTemplate.findFirstOrThrow({ where: { facilityId: admin.facilityId, code: 'SET-BEDAH-MAYOR' } });
  const unit = await prisma.unit.findFirstOrThrow({ where: { facilityId: admin.facilityId, code: 'OK' } });
  const device = await prisma.device.findFirstOrThrow({ where: { facilityId: admin.facilityId, code: 'UAP-01' } });
  const packageCodes: string[] = [];

  for (let i = 0; i < count; i++) {
    const tray = await prisma.tray.create({
      data: { facilityId: admin.facilityId, code: `TR-RU${++traySeq}`, setTemplateId: set.id, homeUnitId: unit.id },
    });
    const created = await receiveTray(receiving, {
      trayCode: tray.code,
      originUnitId: unit.id,
      actualCount: await expectedOf(set.id),
    });
    await recordCleaning(receiving, { caseCode: created.code, outcome: 'PASS', expectedVersion: 1 });
    await recordInspection(packing, { caseCode: created.code, lines: await allGood(created.code), expectedVersion: 2 });
    const pack = await createPackage(packing, { caseCode: created.code, materialLot: 'LOT-RU-01', expectedVersion: 3 });
    packageCodes.push(pack.code);
  }

  const load = await createLoad(machine, { deviceId: device.id, packageCodes });
  await startCycle(machine, { loadCode: load.code, expectedVersion: 1 });
  await completeCycle(machine, { loadCode: load.code, expectedVersion: 2 });
  for (const kind of ['PHYSICAL', 'CHEMICAL', 'BIOLOGICAL'] as const) {
    await recordEvidence(machine, { loadCode: load.code, kind, outcome: 'PASS', source: 'Catatan mesin' });
  }
  const current = await prisma.load.findFirstOrThrow({ where: { code: load.code } });
  await decideQuality(reviewer, { loadCode: load.code, decision: 'RELEASE', expectedVersion: current.version });
  return { loadCode: load.code, packageCodes };
}

describe('notifikasi dan konfirmasi recall oleh unit (Issue #33)', () => {
  it('kapabilitas recall:ack hanya dimiliki peran UNIT', () => {
    expect(can(unitOk, 'recall:ack')).toBe(true);
    expect(can(unitVk, 'recall:ack')).toBe(true);
    expect(can(supervisor, 'recall:ack')).toBe(false);
    expect(can(warehouse, 'recall:ack')).toBe(false);
    expect(can(admin, 'recall:ack')).toBe(false);
  });

  it('unit hanya melihat recall paket unitnya, mengonfirmasi dengan expectedVersion & audit, dan blokir tetap aktif sampai supervisor menutup', async () => {
    const { loadCode, packageCodes } = await releasedBatch(3);
    const [pkgShelf, pkgOk, pkgVk] = packageCodes as [string, string, string];
    const okUnit = await prisma.unit.findFirstOrThrow({ where: { facilityId: admin.facilityId, code: 'OK' } });
    const vkUnit = await prisma.unit.findFirstOrThrow({ where: { facilityId: admin.facilityId, code: 'VK' } });

    const handoverOk = await dispatchPackages(warehouse, { destinationUnitId: okUnit.id, packageCodes: [pkgOk] });
    await acknowledgePackage(unitOk, { handoverCode: handoverOk.code, packageCode: pkgOk, outcome: 'RECEIVED' });
    await dispatchPackages(warehouse, { destinationUnitId: vkUnit.id, packageCodes: [pkgVk] });

    const recall = await openRecall(supervisor, { loadCode, reason: 'Hasil BI inkubator tidak memenuhi' });

    // Isolasi lintas unit: OK hanya melihat pkgOk, VK hanya melihat pkgVk, tidak ada yang melihat pkgShelf.
    const okRecalls = await getUnitOpenRecalls(unitOk);
    const okFound = okRecalls.find((entry) => entry.code === recall.code);
    expect(okFound).toBeDefined();
    expect(okFound!.items.map((item) => item.package.code)).toEqual([pkgOk]);
    expect(await getUnitPendingRecallCount(unitOk)).toBe(1);
    expect((await getAttention(unitOk)).href).toBe('/cssd/recalls');

    const vkRecalls = await getUnitOpenRecalls(unitVk);
    const vkFound = vkRecalls.find((entry) => entry.code === recall.code);
    expect(vkFound).toBeDefined();
    expect(vkFound!.items.map((item) => item.package.code)).toEqual([pkgVk]);
    expect(await getUnitPendingRecallCount(unitVk)).toBe(1);

    // Paket yang direcall tidak boleh dicatat digunakan oleh unit.
    await rejects(recordUsage(unitOk, { handoverCode: handoverOk.code, packageCode: pkgOk }), 'CSSD_PACKAGE_UNAVAILABLE');

    // Hak akses dan batas lintas unit pada mutasi konfirmasi.
    await rejects(
      acknowledgeRecallItem(supervisor, { recallCode: recall.code, packageCode: pkgOk, action: 'QUARANTINED', expectedVersion: 1 }),
      'CSSD_FORBIDDEN',
    );
    await rejects(
      acknowledgeRecallItem(unitVk, { recallCode: recall.code, packageCode: pkgOk, action: 'QUARANTINED', expectedVersion: 1 }),
      'CSSD_NOT_FOUND',
    );
    await rejects(
      acknowledgeRecallItem(unitOk, { recallCode: recall.code, packageCode: pkgShelf, action: 'QUARANTINED', expectedVersion: 1 }),
      'CSSD_NOT_FOUND',
    );
    await rejects(
      acknowledgeRecallItem(unitOk, { recallCode: recall.code, packageCode: pkgOk, action: 'QUARANTINED', expectedVersion: 99 }),
      'CSSD_VERSION_CONFLICT',
    );

    // Unit OK mengonfirmasi sudah dikarantina.
    await acknowledgeRecallItem(unitOk, {
      recallCode: recall.code,
      packageCode: pkgOk,
      action: 'QUARANTINED',
      note: 'Disimpan di lemari karantina ruang OK',
      expectedVersion: 1,
    });

    // Penanda belum dikonfirmasi untuk OK turun jadi 0, tetapi recall masih terbuka & paket masih terblokir.
    expect(await getUnitPendingRecallCount(unitOk)).toBe(0);
    expect(await getUnitPendingRecallCount(unitVk)).toBe(1);

    const recallAfterAck = await getRecall(supervisor, recall.code);
    expect(recallAfterAck!.status).toBe('OPEN');
    const okItemAfterAck = recallAfterAck!.items.find((item) => item.package.code === pkgOk)!;
    expect(okItemAfterAck.status).toBe('IDENTIFIED');
    expect(okItemAfterAck.unitAckStatus).toBe('QUARANTINED');
    expect(okItemAfterAck.unitAckByName).toBe(unitOk.name);
    expect(okItemAfterAck.unitAckNote).toBe('Disimpan di lemari karantina ruang OK');
    expect(okItemAfterAck.version).toBe(2);

    expect((await prisma.package.findFirstOrThrow({ where: { code: pkgOk } })).blocked).toBe(true);
    await rejects(closeRecall(supervisor, { recallCode: recall.code, capa: 'CAPA terlalu dini' }), 'CSSD_RECALL_OPEN_ITEMS');

    // Audit tercatat untuk konfirmasi unit.
    const ackAudit = await prisma.auditEvent.findFirst({
      where: {
        facilityId: admin.facilityId,
        action: 'Recall dikonfirmasi unit: dikarantina',
        entityCode: pkgOk,
        actorId: unitOk.id,
      },
    });
    expect(ackAudit).not.toBeNull();

    // Konfirmasi versi usang ditolak; pembaruan ke dikembalikan dengan versi terbaru diterima.
    await rejects(
      acknowledgeRecallItem(unitOk, { recallCode: recall.code, packageCode: pkgOk, action: 'RETURNED', expectedVersion: 1 }),
      'CSSD_VERSION_CONFLICT',
    );
    await acknowledgeRecallItem(unitOk, {
      recallCode: recall.code,
      packageCode: pkgOk,
      action: 'RETURNED',
      note: 'Diserahkan ke petugas CSSD',
      expectedVersion: 2,
    });
    await rejects(
      acknowledgeRecallItem(unitOk, { recallCode: recall.code, packageCode: pkgOk, action: 'RETURNED', expectedVersion: 3 }),
      'CSSD_INVALID_STATE',
    );

    // Paket tetap terblokir sampai supervisor menindaklanjuti semua paket dan menutup recall dengan CAPA.
    expect((await prisma.package.findFirstOrThrow({ where: { code: pkgOk } })).blocked).toBe(true);
    await updateRecallItem(supervisor, { recallCode: recall.code, packageCode: pkgShelf, status: 'RECOVERED' });
    await updateRecallItem(supervisor, { recallCode: recall.code, packageCode: pkgOk, status: 'RECOVERED', note: 'Diterima dari OK' });
    await updateRecallItem(supervisor, { recallCode: recall.code, packageCode: pkgVk, status: 'RECOVERED', note: 'Ditarik dari VK' });
    await closeRecall(supervisor, { recallCode: recall.code, capa: 'Validasi ulang inkubator BI dan sterilisator' });

    expect((await getUnitOpenRecalls(unitOk)).some((entry) => entry.code === recall.code)).toBe(false);
    expect(await getUnitPendingRecallCount(unitVk)).toBe(0);
    await rejects(
      acknowledgeRecallItem(unitVk, { recallCode: recall.code, packageCode: pkgVk, action: 'RETURNED', expectedVersion: 1 }),
      'CSSD_INVALID_STATE',
    );
  });
});
