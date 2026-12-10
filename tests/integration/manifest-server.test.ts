// Jalur server untuk layar manifest retur (issue #22): Server Action yang dipanggil form
// dan query daftar serta rincian manifest. Aturan domainnya sendiri diuji di manifest.test.ts.
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '@/server/db';
import type { Actor } from '@/server/identity';
import type * as identityModule from '@/server/identity';
import { saveSetTemplate } from '@/server/master';
import { getManifest, getOpenManifests, getUnitManifestsData } from '@/server/pages';
import { CONFLICT_MESSAGE, createTray } from '@/server/workflow';
import { actorByUsername } from './helpers';

// Action membaca sesi dari cookie; di tes, sesi diganti pelaku yang ditentukan.
const session = vi.hoisted(() => ({ actor: null as Actor | null }));
vi.mock('@/server/identity', async (original) => ({
  ...(await original<typeof identityModule>()),
  getActor: async () => session.actor,
}));
// Di luar permintaan Next tidak ada cache halaman untuk disegarkan.
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));

const { closeManifestLineAction, createReturnManifestAction, receiveManifestLineAction } = await import('@/server/actions');

let admin: Actor;
let receiving: Actor;
let unitOk: Actor;
let unitVk: Actor;

const IDLE = { status: 'idle' as const, message: '', at: 0 };
const EXPECTED = 6;

function form(entries: [string, string][]) {
  const data = new FormData();
  for (const [key, value] of entries) data.append(key, value);
  return data;
}

function as(actor: Actor) {
  session.actor = actor;
}

beforeAll(async () => {
  admin = await actorByUsername('latihan.admin');
  receiving = await actorByUsername('latihan.penerimaan');
  unitOk = await actorByUsername('latihan.unit.ok');
  unitVk = await actorByUsername('latihan.unit.vk');

  await saveSetTemplate(admin, {
    code: 'MSV-SET',
    name: 'Set layar manifest',
    description: '',
    shelfLifeDays: 30,
    active: true,
    components: [
      { name: 'Klem', quantity: 4 },
      { name: 'Gunting', quantity: 2 },
    ],
  });
  const set = await prisma.setTemplate.findFirstOrThrow({ where: { facilityId: admin.facilityId, code: 'MSV-SET' } });
  for (const [code, unitId] of [
    ['TR-MSV-1', unitOk.unitId],
    ['TR-MSV-2', unitOk.unitId],
    ['TR-MSV-3', unitOk.unitId],
    ['TR-MSV-VK', unitVk.unitId],
    // Milik OK tetapi paket terakhirnya sudah diterima VK: fisiknya di VK.
    ['TR-MSV-PINDAH', unitOk.unitId],
    // Milik OK tetapi paketnya masih dalam perjalanan ke unit.
    ['TR-MSV-JALAN', unitOk.unitId],
  ] as const) {
    await createTray(admin, { code, setTemplateId: set.id, homeUnitId: unitId! });
  }
  const trayId = async (code: string) => (await prisma.tray.findFirstOrThrow({ where: { facilityId: admin.facilityId, code } })).id;
  await prisma.package.create({
    data: {
      facilityId: admin.facilityId,
      code: 'PK-MSV-PINDAH',
      trayId: await trayId('TR-MSV-PINDAH'),
      setTemplateId: set.id,
      position: 'RECEIVED',
      qualityStatus: 'RELEASED',
      destinationUnitId: unitVk.unitId,
    },
  });
  await prisma.package.create({
    data: {
      facilityId: admin.facilityId,
      code: 'PK-MSV-JALAN',
      trayId: await trayId('TR-MSV-JALAN'),
      setTemplateId: set.id,
      position: 'DISPATCHED',
      qualityStatus: 'RELEASED',
      destinationUnitId: unitOk.unitId,
    },
  });
});

beforeEach(() => {
  session.actor = null;
});

const trayCodes = (data: Awaited<ReturnType<typeof getUnitManifestsData>>) => data.trays.map((tray) => tray.code);

describe('query layar unit', () => {
  it('tray yang bisa dinyatakan hanya yang berada di unit pelaku dan tidak sedang dipakai alur lain', async () => {
    const ok = trayCodes(await getUnitManifestsData(unitOk));
    expect(ok).toEqual(expect.arrayContaining(['TR-MSV-1', 'TR-MSV-2', 'TR-MSV-3']));
    expect(ok).not.toContain('TR-MSV-VK');
    expect(ok).not.toContain('TR-MSV-PINDAH');
    expect(ok).not.toContain('TR-MSV-JALAN');

    const vk = trayCodes(await getUnitManifestsData(unitVk));
    expect(vk).toEqual(expect.arrayContaining(['TR-MSV-VK', 'TR-MSV-PINDAH']));
    expect(vk).not.toContain('TR-MSV-1');

    // Resep yang berlaku ikut, supaya layar bisa menawarkan jumlah komponen.
    const tray = (await getUnitManifestsData(unitOk)).trays.find((item) => item.code === 'TR-MSV-1');
    const recipe = tray?.setTemplate.recipes[0];
    expect(recipe?.components.map((item) => [item.name, item.quantity])).toEqual([
      ['Klem', 4],
      ['Gunting', 2],
    ]);

    // Akun non-unit tidak punya daftar unit.
    expect(await getUnitManifestsData(receiving)).toEqual({ manifests: [], trays: [] });
  });
});

describe('Server Action dan query manifest', () => {
  it('sesi berakhir dan isian tidak valid ditolak dengan pesan', async () => {
    // Layar unit: tray dicentang, jumlahnya di isian per tray.
    const lines = form([
      ['trayCode', 'TR-MSV-1'],
      ['declaredCount-TR-MSV-1', '6'],
    ]);
    expect(await createReturnManifestAction(IDLE, lines)).toMatchObject({ status: 'error', message: expect.stringContaining('Sesi') });

    as(unitOk);
    const noCount = await createReturnManifestAction(
      IDLE,
      form([
        ['trayCode', 'TR-MSV-1'],
        ['declaredCount-TR-MSV-1', ''],
      ]),
    );
    expect(noCount).toMatchObject({ status: 'error', message: 'Isi jumlah komponen tray TR-MSV-1 dengan angka.' });

    // Tanpa tray dicentang: jumlah tray lain yang terisi tidak ikut terkirim.
    const noTray = await createReturnManifestAction(IDLE, form([['declaredCount-TR-MSV-1', '6']]));
    expect(noTray).toMatchObject({ status: 'error', message: 'Centang minimal satu tray yang dikirim ke CSSD.' });

    // Penolakan domain diteruskan apa adanya.
    const otherUnit = await createReturnManifestAction(
      IDLE,
      form([
        ['trayCode', 'TR-MSV-VK'],
        ['declaredCount-TR-MSV-VK', '6'],
      ]),
    );
    expect(otherUnit).toMatchObject({ status: 'error', message: expect.stringContaining('tidak tercatat berada di unit') });

    // Petugas penerimaan tidak membuat manifest.
    as(receiving);
    expect(await createReturnManifestAction(IDLE, lines)).toMatchObject({ status: 'error' });
    expect(await prisma.returnManifest.count({ where: { facilityId: admin.facilityId } })).toBe(0);
  });

  it('unit membuat manifest, CSSD menerima satu baris dan menutup baris lain, manifest selesai', async () => {
    as(unitOk);
    const created = await createReturnManifestAction(
      IDLE,
      form([
        ['trayCode', 'TR-MSV-1'],
        ['declaredCount-TR-MSV-1', '6'],
        ['trayCode', 'TR-MSV-2'],
        ['declaredCount-TR-MSV-2', '5'],
        // Tray yang tidak dicentang tetap mengirim isian jumlahnya, tetapi tidak ikut manifest.
        ['declaredCount-TR-MSV-3', '6'],
        ['note', 'Retur sore'],
      ]),
    );
    expect(created.status).toBe('ok');
    const code = /RT-\d{4}/.exec(created.message)?.[0];
    expect(created.message).toBe(`Manifest ${code} dikirim ke CSSD dengan 2 tray.`);
    if (!code) throw new Error('Kode manifest tidak ada di pesan');

    // Daftar unit: manifest muncul dan tray-nya tidak bisa dipilih lagi.
    const unitData = await getUnitManifestsData(unitOk);
    expect(unitData.manifests[0]).toMatchObject({ code, status: 'OPEN', note: 'Retur sore' });
    expect(unitData.manifests[0]?.lines.map((line) => [line.tray.code, line.declaredCount, line.outcome])).toEqual([
      ['TR-MSV-1', 6, 'PENDING'],
      ['TR-MSV-2', 5, 'PENDING'],
    ]);
    expect(trayCodes(unitData)).not.toContain('TR-MSV-1');
    expect(trayCodes(unitData)).toContain('TR-MSV-3');

    // Unit lain tidak melihat manifest ini.
    expect((await getUnitManifestsData(unitVk)).manifests.map((item) => item.code)).not.toContain(code);
    expect(await getManifest(unitVk, code)).toBeNull();
    expect((await getOpenManifests(unitVk)).map((item) => item.code)).not.toContain(code);

    // Penerimaan: manifest terbuka beserta unit asal.
    const open = await getOpenManifests(receiving);
    const listed = open.find((item) => item.code === code);
    expect(listed?.originUnit.code).toBe(unitOk.unitCode);
    expect(listed?.lines).toHaveLength(2);

    // Rincian: jumlah harapan dari resep yang berlaku.
    let detail = await getManifest(receiving, code);
    expect(detail?.lines.map((line) => [line.tray.code, line.expectedCount, line.recipe?.version])).toEqual([
      ['TR-MSV-1', EXPECTED, 1],
      ['TR-MSV-2', EXPECTED, 1],
    ]);
    expect(await getManifest(receiving, 'RT-9999')).toBeNull();
    const version = String(detail!.version);

    as(receiving);
    const received = await receiveManifestLineAction(
      IDLE,
      form([
        ['manifestCode', code],
        ['trayCode', 'TR-MSV-1'],
        ['actualCount', '6'],
        ['version', version],
      ]),
    );
    expect(received).toMatchObject({
      status: 'ok',
      message: expect.stringMatching(/^Tray TR-MSV-1 dari manifest RT-\d{4} diterima sebagai kasus KS-\d{4}\.$/),
    });

    // Versi lama ditolak: layar harus dimuat ulang.
    const stale = await closeManifestLineAction(
      IDLE,
      form([
        ['manifestCode', code],
        ['trayCode', 'TR-MSV-2'],
        ['note', 'Tertinggal di ruang OK'],
        ['version', version],
      ]),
    );
    expect(stale).toMatchObject({ status: 'error', message: CONFLICT_MESSAGE });

    detail = await getManifest(receiving, code);
    const line1 = detail!.lines.find((line) => line.tray.code === 'TR-MSV-1');
    expect(line1).toMatchObject({ outcome: 'RECEIVED', expectedCount: EXPECTED });
    // Baris yang sudah diterima memakai resep yang diikat ke kasusnya.
    expect(line1?.case?.recipeId).toBe(line1?.recipe?.id);

    const closed = await closeManifestLineAction(
      IDLE,
      form([
        ['manifestCode', code],
        ['trayCode', 'TR-MSV-2'],
        ['note', 'Tertinggal di ruang OK'],
        ['version', String(detail!.version)],
      ]),
    );
    expect(closed).toEqual({ status: 'ok', message: `Tray TR-MSV-2 di manifest ${code} dicatat tidak tiba.`, at: expect.any(Number) });

    expect((await getOpenManifests(receiving)).map((item) => item.code)).not.toContain(code);
    const done = await getManifest(unitOk, code);
    expect(done?.status).toBe('COMPLETED');
    expect(done?.lines.map((line) => [line.tray.code, line.outcome, line.note])).toEqual([
      ['TR-MSV-1', 'RECEIVED', null],
      ['TR-MSV-2', 'NOT_ARRIVED', 'Tertinggal di ruang OK'],
    ]);
  });
});
