// Versi resep set yang eksplisit (issue #4, PRD bagian 6): setiap perubahan isi
// set membuat versi baru, versi lama tidak pernah diubah, dan kasus serta
// inspeksi menunjuk versi yang berlaku saat tray diterima.
import { beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '@/server/db';
import type { Actor } from '@/server/identity';
import { saveSetTemplate, type ComponentInput } from '@/server/master';
import { DomainError, createPackage, createTray, receiveTray, recordCleaning, recordInspection } from '@/server/workflow';
import { actorByUsername, allGood } from './helpers';

let admin: Actor;
let receiving: Actor;
let packing: Actor;

beforeAll(async () => {
  admin = await actorByUsername('latihan.admin');
  receiving = await actorByUsername('latihan.penerimaan');
  packing = await actorByUsername('latihan.pengemasan');
});

async function rejects(promise: Promise<unknown>, code: DomainError['code']) {
  const error = await promise.then(
    () => null,
    (caught: unknown) => caught,
  );
  expect(error).toBeInstanceOf(DomainError);
  expect((error as DomainError).code).toBe(code);
}

/** Elemen ke-i, gagal jelas bila tidak ada. */
function nth<T>(items: T[], index: number): T {
  const item = items[index];
  if (item === undefined) throw new Error(`Elemen ke-${index} tidak ada`);
  return item;
}

async function setByCode(code: string) {
  return prisma.setTemplate.findFirstOrThrow({ where: { facilityId: admin.facilityId, code } });
}

async function recipesOf(code: string) {
  const set = await setByCode(code);
  return prisma.setRecipe.findMany({
    where: { setTemplateId: set.id },
    include: { components: { orderBy: { sortOrder: 'asc' } } },
    orderBy: { version: 'asc' },
  });
}

async function edit(code: string, components: ComponentInput[], extra: { name?: string; expectedVersion?: number } = {}) {
  const set = await setByCode(code);
  return saveSetTemplate(admin, {
    id: set.id,
    code,
    name: extra.name ?? set.name,
    description: set.description,
    shelfLifeDays: set.shelfLifeDays,
    active: set.active,
    components,
    expectedVersion: extra.expectedVersion ?? set.version,
  });
}

async function caseVersion(code: string) {
  return (await prisma.reprocessingCase.findFirstOrThrow({ where: { code } })).version;
}

/** Terima tray, dekontaminasi dan inspeksi lulus, lalu kemas. */
async function runToPackaged(trayCode: string, actualCount: number) {
  const unit = await prisma.unit.findFirstOrThrow({ where: { facilityId: receiving.facilityId, active: true } });
  const created = await receiveTray(receiving, { trayCode, originUnitId: unit.id, actualCount });
  await recordCleaning(receiving, { caseCode: created.code, outcome: 'PASS', expectedVersion: await caseVersion(created.code) });
  await recordInspection(packing, {
    caseCode: created.code,
    lines: await allGood(created.code),
    expectedVersion: await caseVersion(created.code),
  });
  await createPackage(packing, { caseCode: created.code, materialLot: 'LOT-RESEP', expectedVersion: await caseVersion(created.code) });
  return created.code;
}

const V1: ComponentInput[] = [
  { name: 'Klem arteri', quantity: 4 },
  { name: 'Gunting jaringan', quantity: 1 },
];
const V2: ComponentInput[] = [
  { name: 'Klem arteri', quantity: 6 },
  { name: 'Gunting jaringan', quantity: 1 },
  { name: 'Pinset anatomis', quantity: 2 },
];

describe('versi resep set', () => {
  it('set baru langsung punya resep versi 1 dengan komponennya', async () => {
    await saveSetTemplate(admin, {
      code: 'RSP-BARU',
      name: 'Set resep baru',
      description: '',
      shelfLifeDays: 30,
      active: true,
      components: V1,
    });
    const recipes = await recipesOf('RSP-BARU');
    expect(recipes.map((item) => item.version)).toEqual([1]);
    expect(nth(recipes, 0).createdBy).toBe(admin.id);
    expect(nth(recipes, 0).components.map((item) => [item.name, item.quantity])).toEqual([
      ['Klem arteri', 4],
      ['Gunting jaringan', 1],
    ]);
  });

  it('mengubah isi membuat versi baru; versi lama tetap utuh; tanpa perubahan isi tidak ada versi baru', async () => {
    await saveSetTemplate(admin, {
      code: 'RSP-UBAH',
      name: 'Set resep ubah',
      description: '',
      shelfLifeDays: 30,
      active: true,
      components: V1,
    });
    const v1 = nth(await recipesOf('RSP-UBAH'), 0);

    // Hanya nama set yang berubah: resep tetap versi 1.
    await edit('RSP-UBAH', V1, { name: 'Set resep ubah (rev)' });
    expect((await recipesOf('RSP-UBAH')).map((item) => item.version)).toEqual([1]);

    await edit('RSP-UBAH', V2);
    const recipes = await recipesOf('RSP-UBAH');
    expect(recipes.map((item) => item.version)).toEqual([1, 2]);
    // Baris komponen versi 1 tidak disentuh.
    expect(nth(recipes, 0).components).toEqual(v1.components);
    expect(nth(recipes, 1).components.map((item) => [item.name, item.quantity])).toEqual(V2.map((item) => [item.name, item.quantity]));

    const trail = await prisma.auditEvent.findFirstOrThrow({
      where: { facilityId: admin.facilityId, entityType: 'SET', entityCode: 'RSP-UBAH' },
      orderBy: { occurredAt: 'desc' },
    });
    expect(trail.detail).toContain('versi resep 2');
  });

  it('perubahan bersamaan ditolak lewat expectedVersion', async () => {
    await saveSetTemplate(admin, {
      code: 'RSP-KONFLIK',
      name: 'Set resep konflik',
      description: '',
      shelfLifeDays: 30,
      active: true,
      components: V1,
    });
    const stale = (await setByCode('RSP-KONFLIK')).version;
    await edit('RSP-KONFLIK', V2, { expectedVersion: stale });
    await rejects(edit('RSP-KONFLIK', V1, { expectedVersion: stale }), 'CSSD_VERSION_CONFLICT');
    expect((await recipesOf('RSP-KONFLIK')).map((item) => item.version)).toEqual([1, 2]);
  });

  it('ubah set di tengah alur: inspeksi lama menunjuk versi 1, inspeksi baru versi 2', async () => {
    await saveSetTemplate(admin, {
      code: 'RSP-ALUR',
      name: 'Set resep alur',
      description: '',
      shelfLifeDays: 30,
      active: true,
      components: V1,
    });
    const set = await setByCode('RSP-ALUR');
    const unit = await prisma.unit.findFirstOrThrow({ where: { facilityId: admin.facilityId, active: true } });
    await createTray(admin, { code: 'TR-RSP-1', setTemplateId: set.id, homeUnitId: unit.id });
    await createTray(admin, { code: 'TR-RSP-2', setTemplateId: set.id, homeUnitId: unit.id });

    const oldCase = await runToPackaged('TR-RSP-1', 5);

    // Kasus kedua sedang diinspeksi: isi set tidak boleh diubah di bawahnya.
    const busy = await receiveTray(receiving, { trayCode: 'TR-RSP-2', originUnitId: unit.id, actualCount: 5 });
    await recordCleaning(receiving, { caseCode: busy.code, outcome: 'PASS', expectedVersion: await caseVersion(busy.code) });
    await rejects(edit('RSP-ALUR', V2), 'CSSD_INVALID_STATE');
    expect((await recipesOf('RSP-ALUR')).map((item) => item.version)).toEqual([1]);
    await recordInspection(packing, {
      caseCode: busy.code,
      lines: await allGood(busy.code),
      expectedVersion: await caseVersion(busy.code),
    });
    await createPackage(packing, { caseCode: busy.code, materialLot: 'LOT-RESEP', expectedVersion: await caseVersion(busy.code) });

    // Setelah kasus selesai dikemas, isi set direvisi menjadi versi 2.
    await edit('RSP-ALUR', V2);
    const recipes = await recipesOf('RSP-ALUR');
    const v1 = nth(recipes, 0);
    const v2 = nth(recipes, 1);

    // Tray kembali dari unit lalu diproses dengan resep versi 2.
    await prisma.package.updateMany({ where: { tray: { code: 'TR-RSP-1' } }, data: { position: 'RECEIVED' } });
    const newCase = await runToPackaged('TR-RSP-1', 9);

    const cases = await prisma.reprocessingCase.findMany({
      where: { code: { in: [oldCase, busy.code, newCase] } },
      include: { recipe: true, inspections: { include: { recipe: true, lines: { include: { component: true } } } } },
    });
    const byCode = new Map(cases.map((item) => [item.code, item]));

    for (const code of [oldCase, busy.code]) {
      const item = byCode.get(code)!;
      expect(item.recipe.version).toBe(1);
      expect(item.expectedCount).toBe(5);
      expect(nth(item.inspections, 0).recipe.version).toBe(1);
      // Baris inspeksi lama tetap tertaut ke komponen versi 1, bukan dilepas.
      expect(nth(item.inspections, 0).lines.map((line) => line.component?.recipeId)).toEqual(v1.components.map(() => v1.id));
      expect(nth(item.inspections, 0).lines.map((line) => [line.name, line.expected])).toEqual([
        ['Klem arteri', 4],
        ['Gunting jaringan', 1],
      ]);
    }

    const fresh = byCode.get(newCase)!;
    expect(fresh.recipe.version).toBe(2);
    expect(fresh.expectedCount).toBe(9);
    expect(nth(fresh.inspections, 0).recipe.id).toBe(v2.id);
    expect(nth(fresh.inspections, 0).lines.map((line) => [line.name, line.expected, line.component?.recipeId])).toEqual([
      ['Klem arteri', 6, v2.id],
      ['Gunting jaringan', 1, v2.id],
      ['Pinset anatomis', 2, v2.id],
    ]);
  });

  it('inspeksi menolak komponen dari versi resep lain', async () => {
    const v1 = nth(await recipesOf('RSP-ALUR'), 0);
    const unit = await prisma.unit.findFirstOrThrow({ where: { facilityId: admin.facilityId, active: true } });
    await prisma.package.updateMany({ where: { tray: { code: 'TR-RSP-2' } }, data: { position: 'RECEIVED' } });
    const created = await receiveTray(receiving, { trayCode: 'TR-RSP-2', originUnitId: unit.id, actualCount: 9 });
    await recordCleaning(receiving, { caseCode: created.code, outcome: 'PASS', expectedVersion: await caseVersion(created.code) });
    const staleLines = v1.components.map((component) => ({
      componentId: component.id,
      actual: component.quantity,
      condition: 'OK' as const,
    }));
    await rejects(
      recordInspection(packing, { caseCode: created.code, lines: staleLines, expectedVersion: await caseVersion(created.code) }),
      'CSSD_VALIDATION',
    );
  });
});
