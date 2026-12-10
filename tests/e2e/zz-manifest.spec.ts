// Manifest retur: unit menyatakan tray kotor, operator penerimaan menerima per baris
// sampai manifest selesai. Memakai akun dan data latihan yang sama dengan tes lain.
import { expect, test } from '@playwright/test';
import { codeFrom, expectAccessible, expectSaved, loginAs, rejection } from './helpers';

test.describe.configure({ mode: 'serial' });

let manifestCode = '';
let trayTerima = '';
let trayTutup = '';

test('petugas unit membuat manifest retur berisi tray kotor', async ({ page, context }) => {
  await loginAs(context, 'UNIT');
  await page.goto('/cssd/manifests');
  await expectAccessible(page);

  // Tray diambil dari layar, supaya tes tidak bergantung nomor tray latihan. Jumlah komponen
  // terisi dari isi set; di sini diubah ke 6 supaya selisih di penerimaan bisa diuji.
  const pilihan = page.getByRole('checkbox', { name: /^Kirim TR-/ });
  trayTerima = ((await pilihan.nth(0).getAttribute('value')) ?? '').trim();
  await pilihan.nth(0).check();
  await expect(page.getByLabel(`Jumlah komponen ${trayTerima}`)).not.toHaveValue('');
  await page.getByLabel(`Jumlah komponen ${trayTerima}`).fill('6');
  if ((await pilihan.count()) > 1) {
    trayTutup = ((await pilihan.nth(1).getAttribute('value')) ?? '').trim();
    await pilihan.nth(1).check();
    await page.getByLabel(`Jumlah komponen ${trayTutup}`).fill('6');
  }
  await page.getByRole('button', { name: 'Kirim tray terpilih ke CSSD' }).click();

  manifestCode = await codeFrom(page, /Manifest (RT-\d+) dikirim/);
  const card = page.locator('.admin-row').filter({ hasText: manifestCode });
  await expect(card).toContainText(trayTerima);
  if (trayTutup) await expect(card).toContainText(trayTutup);
  await expect(card.getByText('Belum diterima').first()).toBeVisible();
});

test('operator penerimaan menerima tray dari manifest, selisih wajib catatan', async ({ page, context }) => {
  await loginAs(context, 'RECEIVING');
  // Operator penerimaan harus bisa sampai ke manifest lewat menu, seperti naskah UAT 5.3.
  await page.goto('/cssd/receiving');
  await page.locator('.nav--desktop').getByRole('link', { name: 'Manifest Retur' }).click();
  await expect(page).toHaveURL(/\/cssd\/manifests$/);
  await expectAccessible(page);

  const manifest = page.locator('.case-row').filter({ hasText: manifestCode }).first();
  await expect(manifest).toContainText('Unit OK');

  // Jumlah berbeda tanpa catatan ditolak.
  const baris = manifest.locator('li.case-row').filter({ hasText: trayTerima }).first();
  await baris.getByLabel(`Jumlah aktual ${trayTerima}`).fill('5');
  await baris.getByRole('button', { name: 'Terima tray' }).click();
  await expect(rejection(page)).toContainText('berbeda dari yang dinyatakan unit (6)');

  await baris.getByLabel(`Kondisi ${trayTerima}`).fill('Kurang satu komponen');
  await baris.getByRole('button', { name: 'Terima tray' }).click();
  await expectSaved(page, new RegExp(`Tray ${trayTerima} dari manifest ${manifestCode} diterima sebagai kasus KS-\\d+`));
});

test('operator penerimaan menutup tray yang tidak tiba, manifest selesai', async ({ page, context }) => {
  await loginAs(context, 'RECEIVING');
  await page.goto('/cssd/manifests');

  // Tidak ada baris lagi: manifest dengan satu tray sudah selesai setelah diterima.
  const masihTerbuka = (await page.locator('.case-row').filter({ hasText: manifestCode }).count()) > 0;
  if (masihTerbuka) {
    const manifest = page.locator('.case-row').filter({ hasText: manifestCode }).first();
    await manifest.getByLabel(`Alasan ${trayTutup} tidak tiba`).fill('Tray tertinggal di unit');
    await manifest.getByRole('button', { name: 'Tray tidak tiba' }).click();
    await expectSaved(page, `Tray ${trayTutup} di manifest ${manifestCode} dicatat tidak tiba.`);
  }

  await expect(page.getByText('Manifest terbuka (0)')).toBeVisible();

  await loginAs(context, 'UNIT');
  await page.goto('/cssd/manifests');
  const card = page.locator('.admin-row').filter({ hasText: manifestCode });
  await expect(card.getByText('Selesai', { exact: true })).toBeVisible();
  await expect(card.getByText('Diterima', { exact: true })).toBeVisible();
  await expectAccessible(page);
});
