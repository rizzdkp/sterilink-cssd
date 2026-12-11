// Pelacakan kekurangan instrumen: unit menyatakan isi per komponen saat mengirim tray,
// inspeksi CSSD mencatat kekurangan (hilang atau rusak) dengan asal laporannya, tray
// ditahan, dan supervisor menindaklanjuti sampai tray kembali ke dekontaminasi.
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { prisma } from '@/server/db';
import type { Actor } from '@/server/identity';
import type * as identityModule from '@/server/identity';
import { getLossesData, getMyTasks, getTrace } from '@/server/pages';
import { buildExport, resolvePeriod } from '@/server/reports';
import {
  DomainError,
  createPackage,
  createReturnManifest,
  receiveManifestLine,
  receiveTray,
  recordCleaning,
  recordInspection,
  requestReplacement,
  resolveLoss,
} from '@/server/workflow';
import { actorByUsername, allGood } from './helpers';

const session = vi.hoisted(() => ({ actor: null as Actor | null }));
vi.mock('@/server/identity', async (original) => ({
  ...(await original<typeof identityModule>()),
  getActor: async () => session.actor,
}));
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));

const { createReturnManifestAction } = await import('@/server/actions');

const IDLE = { status: 'idle' as const, message: '', at: 0 };

let receiving: Actor;
let packing: Actor;
let supervisor: Actor;
let auditor: Actor;
let unitOk: Actor;

beforeAll(async () => {
  receiving = await actorByUsername('latihan.penerimaan');
  packing = await actorByUsername('latihan.pengemasan');
  supervisor = await actorByUsername('latihan.supervisor');
  auditor = await actorByUsername('latihan.auditor');
  unitOk = await actorByUsername('latihan.unit.ok');
});

async function expectDomainError(promise: Promise<unknown>, code: string, message?: string | RegExp) {
  const error = await promise.then(
    () => null,
    (caught: unknown) => caught,
  );
  expect(error).toBeInstanceOf(DomainError);
  expect((error as DomainError).code).toBe(code);
  if (message) expect((error as DomainError).message).toMatch(message);
}

let trayCounter = 0;
async function newTray() {
  const set = await prisma.setTemplate.findFirstOrThrow({ where: { facilityId: unitOk.facilityId, code: 'SET-BEDAH-MAYOR' } });
  const unit = await prisma.unit.findFirstOrThrow({ where: { facilityId: unitOk.facilityId, code: 'OK' } });
  return prisma.tray.create({
    data: { facilityId: unitOk.facilityId, code: `TR-KH${++trayCounter}`, setTemplateId: set.id, homeUnitId: unit.id },
  });
}

async function recipeOf(setTemplateId: string) {
  const recipe = await prisma.setRecipe.findFirstOrThrow({
    where: { setTemplateId },
    orderBy: { version: 'desc' },
    include: { components: { orderBy: { sortOrder: 'asc' } } },
  });
  return recipe.components;
}

const caseOf = (code: string) => prisma.reprocessingCase.findFirstOrThrow({ where: { code } });

/** Tray dikirim lewat manifest, diterima, dan lulus dekontaminasi: siap diinspeksi. */
async function trayAtInspection(components?: { componentId: string; declared: number }[], declaredNote?: string) {
  const tray = await newTray();
  const manifest = await createReturnManifest(unitOk, { lines: [{ trayCode: tray.code, components, declaredNote }] });
  const line = await prisma.returnManifestLine.findFirstOrThrow({ where: { manifestId: manifest.id } });
  const created = await receiveManifestLine(receiving, {
    manifestCode: manifest.code,
    trayCode: tray.code,
    actualCount: line.declaredCount,
    conditionNote: 'Sesuai pernyataan unit',
    expectedVersion: 1,
  });
  await recordCleaning(receiving, { caseCode: created.code, outcome: 'PASS', expectedVersion: 1 });
  return { tray, manifest, created, recipe: await recipeOf(tray.setTemplateId) };
}

describe('unit menyatakan isi tray per komponen', () => {
  it('komponen yang tidak diubah dianggap lengkap; yang kurang wajib keterangan', async () => {
    const tray = await newTray();
    const [first, second] = await recipeOf(tray.setTemplateId);
    const total = (await recipeOf(tray.setTemplateId)).reduce((sum, item) => sum + item.quantity, 0);

    await expectDomainError(
      createReturnManifest(unitOk, {
        lines: [{ trayCode: tray.code, components: [{ componentId: first!.id, declared: first!.quantity - 1 }] }],
      }),
      'CSSD_VALIDATION',
      new RegExp(`kurang ${first!.name} 1`),
    );
    await expectDomainError(
      createReturnManifest(unitOk, {
        lines: [{ trayCode: tray.code, components: [{ componentId: second!.id, declared: second!.quantity + 1 }] }],
      }),
      'CSSD_VALIDATION',
      /melebihi isi set/,
    );
    await expectDomainError(
      createReturnManifest(unitOk, { lines: [{ trayCode: tray.code, components: [{ componentId: 'bukan-komponen', declared: 1 }] }] }),
      'CSSD_VALIDATION',
      /tidak cocok dengan isi set/,
    );

    const manifest = await createReturnManifest(unitOk, {
      lines: [
        {
          trayCode: tray.code,
          components: [{ componentId: first!.id, declared: first!.quantity - 1 }],
          declaredNote: 'Tertinggal di kamar operasi 3',
        },
      ],
    });
    const line = await prisma.returnManifestLine.findFirstOrThrow({ where: { manifestId: manifest.id }, include: { components: true } });
    expect(line.declaredCount).toBe(total - 1);
    expect(line.declaredNote).toBe('Tertinggal di kamar operasi 3');
    expect(line.components).toHaveLength((await recipeOf(tray.setTemplateId)).length);
    expect(line.components.find((item) => item.componentId === first!.id)).toMatchObject({
      expected: first!.quantity,
      declared: first!.quantity - 1,
    });
  });

  it('form unit mengirim rincian per komponen lewat isian declared-<tray>-<komponen>', async () => {
    const tray = await newTray();
    const [first] = await recipeOf(tray.setTemplateId);
    session.actor = unitOk;
    const data = new FormData();
    data.append('trayCode', tray.code);
    data.append(`declared-${tray.code}-${first!.id}`, String(first!.quantity - 1));
    data.append(`declaredNote-${tray.code}`, 'Patah saat operasi, dibuang unit');
    const result = await createReturnManifestAction(IDLE, data);
    expect(result).toMatchObject({ status: 'ok' });
    const line = await prisma.returnManifestLine.findFirstOrThrow({ where: { trayId: tray.id }, include: { components: true } });
    expect(line.components.find((item) => item.componentId === first!.id)?.declared).toBe(first!.quantity - 1);
  });
});

describe('inspeksi mencatat kekurangan dan menahan tray', () => {
  it('kekurangan dibagi: bagian yang sudah dinyatakan unit dan bagian yang ditemukan CSSD', async () => {
    const set = await prisma.setTemplate.findFirstOrThrow({ where: { facilityId: unitOk.facilityId, code: 'SET-BEDAH-MAYOR' } });
    const [first] = await recipeOf(set.id);
    expect(first!.quantity).toBeGreaterThanOrEqual(2);
    // Unit menyatakan kurang 1; CSSD mendapati kurang 2.
    const { created } = await trayAtInspection(
      [{ componentId: first!.id, declared: first!.quantity - 1 }],
      'Tertinggal di kamar operasi 3',
    );
    const lines = (await allGood(created.code)).map((line) =>
      line.componentId === first!.id
        ? { ...line, actual: first!.quantity - 2, condition: 'MISSING' as const, note: 'Tidak ada di tray' }
        : line,
    );
    const result = await recordInspection(packing, { caseCode: created.code, lines, expectedVersion: 2 });
    expect(result).toMatchObject({ passed: false, held: true });
    expect(result.lossCodes).toHaveLength(2);

    const losses = await prisma.instrumentLoss.findMany({ where: { caseId: created.id }, orderBy: { code: 'asc' } });
    expect(losses.map((item) => [item.origin, item.quantity, item.kind, item.status])).toEqual([
      ['UNIT', 1, 'MISSING', 'REPORTED'],
      ['INSPECTION', 1, 'MISSING', 'REPORTED'],
    ]);
    expect(losses[0]!.name).toBe(first!.name);
    // Bagian dari unit membawa keterangan unit; bagian temuan CSSD membawa catatan inspeksi.
    expect(losses.map((item) => item.note)).toEqual(['Tertinggal di kamar operasi 3', 'Tidak ada di tray']);
    expect((await caseOf(created.code)).status).toBe('INCOMPLETE');

    // Tray yang ditahan tidak bisa dikemas dan tidak bisa dikirim ulang unit.
    await expectDomainError(
      createPackage(packing, { caseCode: created.code, materialLot: 'LOT-KH-1', expectedVersion: 3 }),
      'CSSD_INVALID_STATE',
    );
    const heldTray = await prisma.tray.findUniqueOrThrow({ where: { id: created.trayId } });
    await expectDomainError(createReturnManifest(unitOk, { lines: [{ trayCode: heldTray.code }] }), 'CSSD_TRAY_BUSY');

    const audit = await prisma.auditEvent.findFirstOrThrow({ where: { entityCode: created.code, action: 'Inspeksi gagal, tray ditahan' } });
    expect(audit.related).toContain(` ${losses[0]!.code} `);
  });

  it('rusak: jumlah aktual adalah yang layak pakai; rusak tanpa pengurangan ditolak', async () => {
    const { created, recipe } = await trayAtInspection();
    const target = recipe[1]!;
    const damagedSame = (await allGood(created.code)).map((line) =>
      line.componentId === target.id ? { ...line, condition: 'DAMAGED' as const, note: 'Ujung bengkok' } : line,
    );
    await expectDomainError(
      recordInspection(packing, { caseCode: created.code, lines: damagedSame, expectedVersion: 2 }),
      'CSSD_VALIDATION',
      /jumlah aktual sama dengan isi set/,
    );
    const damaged = damagedSame.map((line) => (line.componentId === target.id ? { ...line, actual: target.quantity - 1 } : line));
    const result = await recordInspection(packing, { caseCode: created.code, lines: damaged, expectedVersion: 2 });
    const [loss] = await prisma.instrumentLoss.findMany({ where: { caseId: created.id } });
    expect(result.held).toBe(true);
    expect(loss).toMatchObject({ kind: 'DAMAGED', origin: 'INSPECTION', quantity: 1, name: target.name, note: 'Ujung bengkok' });
  });

  it('jumlah lebih dari isi set tidak dicatat sebagai kekurangan: tray kembali ke dekontaminasi', async () => {
    const { created, recipe } = await trayAtInspection();
    const lines = (await allGood(created.code)).map((line) =>
      line.componentId === recipe[0]!.id ? { ...line, actual: recipe[0]!.quantity + 1, note: 'Ada instrumen set lain' } : line,
    );
    const result = await recordInspection(packing, { caseCode: created.code, lines, expectedVersion: 2 });
    expect(result).toMatchObject({ passed: false, held: false, lossCodes: [] });
    expect((await caseOf(created.code)).status).toBe('RECEIVED');
  });

  it('tray tanpa manifest: seluruh kekurangan tercatat ditemukan saat inspeksi', async () => {
    const tray = await newTray();
    const created = await receiveTray(receiving, {
      trayCode: tray.code,
      originUnitId: '',
      actualCount: (await allGoodCount(tray.setTemplateId)) - 1,
      conditionNote: 'Kurang satu',
    });
    await recordCleaning(receiving, { caseCode: created.code, outcome: 'PASS', expectedVersion: 1 });
    const recipe = await recipeOf(tray.setTemplateId);
    const lines = (await allGood(created.code)).map((line) =>
      line.componentId === recipe[0]!.id
        ? { ...line, actual: recipe[0]!.quantity - 1, condition: 'MISSING' as const, note: 'Hilang' }
        : line,
    );
    await recordInspection(packing, { caseCode: created.code, lines, expectedVersion: 2 });
    const losses = await prisma.instrumentLoss.findMany({ where: { caseId: created.id } });
    expect(losses.map((item) => item.origin)).toEqual(['INSPECTION']);
  });
});

async function allGoodCount(setTemplateId: string) {
  return (await recipeOf(setTemplateId)).reduce((sum, item) => sum + item.quantity, 0);
}

describe('supervisor menindaklanjuti kekurangan', () => {
  it('ajukan pengadaan, lalu diganti dan ditemukan: tray kembali ke dekontaminasi setelah semuanya selesai', async () => {
    const { created, recipe } = await trayAtInspection();
    const lines = (await allGood(created.code)).map((line) => {
      if (line.componentId === recipe[0]!.id)
        return { ...line, actual: recipe[0]!.quantity - 1, condition: 'MISSING' as const, note: 'Hilang' };
      if (line.componentId === recipe[1]!.id)
        return { ...line, actual: recipe[1]!.quantity - 1, condition: 'DAMAGED' as const, note: 'Patah' };
      return line;
    });
    const { lossCodes } = await recordInspection(packing, { caseCode: created.code, lines, expectedVersion: 2 });
    const [missing, damaged] = lossCodes;

    // Hanya supervisor; operator pengemasan dan auditor tidak bisa.
    await expectDomainError(requestReplacement(packing, { lossCode: missing!, expectedVersion: 1 }), 'CSSD_FORBIDDEN');
    await expectDomainError(
      resolveLoss(auditor, { lossCode: missing!, outcome: 'FOUND', note: 'Di wastafel', expectedVersion: 1 }),
      'CSSD_FORBIDDEN',
    );

    const before = (await getMyTasks(supervisor)).find((task) => task.href === '/cssd/losses')!.count;
    await requestReplacement(supervisor, { lossCode: missing!, requestRef: 'PGD-2026-117', expectedVersion: 1 });
    expect((await getMyTasks(supervisor)).find((task) => task.href === '/cssd/losses')!.count).toBe(before - 1);
    await expectDomainError(requestReplacement(supervisor, { lossCode: missing!, expectedVersion: 2 }), 'CSSD_INVALID_STATE');
    await expectDomainError(requestReplacement(supervisor, { lossCode: damaged!, expectedVersion: 9 }), 'CSSD_VERSION_CONFLICT');

    const { procurement } = await getLossesData(supervisor, { open: true });
    const need = procurement.find((row) => row.name === recipe[0]!.name);
    expect(need?.quantity).toBeGreaterThanOrEqual(1);
    expect(need?.requested).toBeGreaterThanOrEqual(1);

    await expectDomainError(
      resolveLoss(supervisor, { lossCode: missing!, outcome: 'REPLACED', note: '', expectedVersion: 2 }),
      'CSSD_VALIDATION',
      /asal komponen pengganti/,
    );
    const first = await resolveLoss(supervisor, { lossCode: missing!, outcome: 'REPLACED', note: 'BAST pengadaan 12', expectedVersion: 2 });
    expect(first.released).toBe(false);
    expect((await caseOf(created.code)).status).toBe('INCOMPLETE');

    const second = await resolveLoss(supervisor, {
      lossCode: damaged!,
      outcome: 'FOUND',
      note: 'Diperbaiki bengkel RS',
      expectedVersion: 1,
    });
    expect(second.released).toBe(true);
    expect((await caseOf(created.code)).status).toBe('RECEIVED');
    await expectDomainError(
      resolveLoss(supervisor, { lossCode: damaged!, outcome: 'FOUND', note: 'Lagi', expectedVersion: 2 }),
      'CSSD_INVALID_STATE',
    );

    const saved = await prisma.instrumentLoss.findFirstOrThrow({ where: { code: missing! } });
    expect(saved).toMatchObject({ status: 'REPLACED', requestRef: 'PGD-2026-117', resolutionNote: 'BAST pengadaan 12' });
    const events = await prisma.auditEvent.findMany({ where: { entityCode: created.code }, orderBy: { occurredAt: 'asc' } });
    expect(events.at(-1)!.action).toBe('Tray lengkap kembali, proses ulang');
  });
});

describe('pelacakan dan ekspor', () => {
  it('pelacakan kasus memuat rincian unit, inspeksi dan kekurangan; ekspor CSV untuk pengadaan', async () => {
    // Rincian kosong: unit menyatakan semua komponen lengkap.
    const { created, recipe, tray } = await trayAtInspection([]);
    const lines = (await allGood(created.code)).map((line) =>
      line.componentId === recipe[0]!.id
        ? { ...line, actual: recipe[0]!.quantity - 1, condition: 'MISSING' as const, note: '=HYPERLINK("x")' }
        : line,
    );
    const { lossCodes } = await recordInspection(packing, { caseCode: created.code, lines, expectedVersion: 2 });

    const trace = await getTrace(supervisor, created.code);
    expect(trace.found?.manifestLine?.components.length).toBe(recipe.length);
    expect(trace.found?.inspections[0]?.lines.length).toBe(recipe.length);
    expect(trace.found?.losses.map((item) => item.code)).toEqual(lossCodes);
    const trayTrace = await getTrace(supervisor, tray.code);
    expect(trayTrace.tray?.losses.map((item) => item.code)).toEqual(lossCodes);

    const period = resolvePeriod(auditor.timeZone);
    const exported = await buildExport(auditor, 'losses', period);
    expect(exported.csv).toContain(lossCodes[0]);
    // Catatan berawalan "=" tidak dijalankan Excel sebagai rumus.
    expect(exported.csv).toContain(`"'=HYPERLINK(""x"")"`);
    await expectDomainError(buildExport(receiving, 'losses', period), 'CSSD_FORBIDDEN');
  });
});
