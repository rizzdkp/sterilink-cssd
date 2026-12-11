// Pelacakan instrumen sampai pengadaan: unit menyatakan satu komponen kurang saat mengirim
// tray, CSSD mendapati kekurangan yang sama saat inspeksi, tray ditahan, lalu supervisor
// mengajukan pengadaan dan mencatat penggantinya sampai tray kembali ke dekontaminasi.
import { expect, test } from '@playwright/test';
import { codeFrom, expectAccessible, expectSaved, loginAs } from './helpers';

test.describe.configure({ mode: 'serial' });

let tray = '';
let komponen = '';
let isiKomponen = 0;
let lossCode = '';

test('unit menyatakan satu komponen kurang saat mengirim tray', async ({ page, context }) => {
  await loginAs(context, 'UNIT');
  await page.goto('/cssd/manifests');
  const pilihan = page.getByRole('checkbox', { name: /^Kirim TR-/ });
  tray = ((await pilihan.first().getAttribute('value')) ?? '').trim();
  await pilihan.first().check();

  const baris = page.locator('tr').filter({ has: page.getByRole('checkbox', { name: `Kirim ${tray}` }) });
  await baris.getByText(/komponen, lengkap/).click();
  const jumlah = baris.getByRole('spinbutton', { name: new RegExp(`^Jumlah .+ di ${tray}$`) }).first();
  komponen = ((await jumlah.getAttribute('aria-label')) ?? '').replace(/^Jumlah /, '').replace(` di ${tray}`, '');
  isiKomponen = Number(await jumlah.inputValue());
  await jumlah.fill(String(isiKomponen - 1));

  // Kurang tanpa keterangan ditolak dengan nama komponennya.
  await page.getByRole('button', { name: 'Kirim tray terpilih ke CSSD' }).click();
  await expect(page.locator('.feedback--error')).toContainText(`kurang ${komponen} 1`);

  await baris.getByLabel(`Keterangan kurang ${tray}`).fill('Tertinggal di kamar operasi 3');
  await page.getByRole('button', { name: 'Kirim tray terpilih ke CSSD' }).click();
  await codeFrom(page, /Manifest (RT-\d+) dikirim/);
});

test('penerimaan dan dekontaminasi tray dari manifest', async ({ page, context }) => {
  await loginAs(context, 'RECEIVING');
  await page.goto('/cssd/manifests');
  const baris = page.locator('li.case-row').filter({ hasText: tray }).last();
  await expect(baris).toContainText(`Unit menyatakan kurang: ${komponen} 1`);
  await baris.getByLabel(`Kondisi ${tray}`).fill('Sesuai pernyataan unit');
  await baris.getByRole('button', { name: 'Terima tray' }).click();
  await expectSaved(page, new RegExp(`Tray ${tray} dari manifest RT-\\d+ diterima`));

  await page.goto('/cssd/receiving');
  await page
    .locator('li.case-row')
    .filter({ hasText: `Tray ${tray}` })
    .getByRole('button', { name: 'Dekontaminasi lulus' })
    .click();
  await expectSaved(page, 'lanjut ke inspeksi');
});

test('inspeksi mendapati komponen hilang: tray ditahan', async ({ page, context }) => {
  await loginAs(context, 'PACKING');
  await page.goto('/cssd/receiving');
  const kasus = page.locator('li.case-row').filter({ hasText: `Tray ${tray}` });
  await kasus.getByLabel(`Jumlah aktual ${komponen}`).fill(String(isiKomponen - 1));
  await kasus.getByLabel(`Kondisi ${komponen}`).selectOption({ label: 'Hilang' });
  await kasus.getByLabel(`Catatan ${komponen}`).fill('Tidak ada di tray');
  await kasus.getByRole('button', { name: 'Simpan hasil inspeksi' }).click();
  lossCode = await codeFrom(page, /tray ditahan\. Kekurangan (KH-\d+)/);

  await expect(kasus).toContainText('Ditahan: komponen kurang');
  await expect(kasus).toContainText(lossCode);
  await expect(kasus.getByRole('button', { name: 'Buat paket' })).toHaveCount(0);
});

test('supervisor mengajukan pengadaan lalu mencatat pengganti; tray kembali ke dekontaminasi', async ({ page, context }) => {
  await loginAs(context, 'SUPERVISOR');
  await page.goto('/cssd');
  await page.getByRole('link', { name: /instrumen hilang atau rusak belum ditindaklanjuti/ }).click();
  await expect(page).toHaveURL(/\/cssd\/losses$/);
  await expectAccessible(page);

  const kebutuhan = page.locator('section').filter({ has: page.getByRole('heading', { name: /Kebutuhan pengadaan/ }) });
  await expect(kebutuhan.getByRole('row', { name: new RegExp(komponen) })).toBeVisible();

  const baris = page.locator('.admin-row').filter({ hasText: lossCode });
  await expect(baris).toContainText('Dilaporkan unit saat kirim');
  await baris.getByLabel(`Nomor pengajuan ${lossCode}`).fill('PGD-2026-117');
  await baris.getByRole('button', { name: 'Ajukan pengadaan' }).click();
  await expectSaved(page, `Kekurangan ${lossCode} dicatat sudah diajukan ke pengadaan.`);
  await expect(baris).toContainText('Diajukan pengadaan');

  await baris.getByLabel(`Keterangan penyelesaian ${lossCode}`).fill('BAST pengadaan no. 12');
  await baris.getByRole('button', { name: 'Sudah diganti' }).click();
  await expectSaved(page, new RegExp(`Tray ${tray} lengkap kembali dan masuk antrean dekontaminasi`));

  // Riwayat tray menyimpan kekurangan dan penyelesaiannya.
  await page.goto(`/cssd/trace?code=${tray}`);
  const riwayat = page.locator('section').filter({ has: page.getByRole('heading', { name: `Tray ${tray}` }) });
  await expect(riwayat).toContainText(lossCode);
  await expect(riwayat).toContainText('Diganti: BAST pengadaan no. 12');
  await expectAccessible(page);
});
