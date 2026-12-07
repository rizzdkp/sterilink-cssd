// Celah E2E yang ditemukan saat menulis naskah UAT (issue #7): P-18 pencatatan
// mundur lewat layar Penerimaan, dan P-11 pindah rak lewat layar Stok.
// Playwright (workers: 1) menjalankan berkas menurut abjad, jadi nama berawalan
// `x-` menempatkan berkas ini setelah workflow.spec.ts (tray latihan TR-0061
// belum tersentuh) dan sebelum zz-production.spec.ts.
import { expect, test } from '@playwright/test';
import { toFacilityLocal } from '../../src/server/time';
import { codeFrom, expectSaved, loginAs, rejection } from './helpers';

test.describe.configure({ mode: 'serial' });

test('pencatatan mundur penerimaan: alasan wajib, batas 72 jam, waktu kejadian tersimpan', async ({ page, context }) => {
  await loginAs(context, 'RECEIVING');
  await page.goto('/cssd/receiving');
  const form = page.locator('form').filter({ has: page.getByRole('button', { name: 'Catat penerimaan' }) });
  await form.getByLabel('Kode tray').fill('TR-0061');
  await form.getByLabel('Unit asal').selectOption({ label: 'OK (Instalasi Bedah Sentral)' });
  await form.getByLabel('Jumlah komponen aktual').fill('15');
  await form.getByText('Kejadian sudah lewat? Catat dengan waktu sebenarnya').click();

  // Waktu lampau tanpa alasan ditolak.
  await form.getByLabel('Waktu kejadian (zona fasilitas)').fill(toFacilityLocal(new Date(Date.now() - 2 * 3_600_000), 'Asia/Jakarta'));
  await form.getByRole('button', { name: 'Catat penerimaan' }).click();
  await expect(rejection(page)).toContainText('wajib disertai alasan');

  // Lebih dari 72 jam ke belakang ditolak, dengan arahan prosedur koreksi.
  await form.getByLabel('Waktu kejadian (zona fasilitas)').fill(toFacilityLocal(new Date(Date.now() - 80 * 3_600_000), 'Asia/Jakarta'));
  await form.getByLabel('Alasan pencatatan mundur').fill('Jaringan putus 07.40 sampai 09.10');
  await form.getByRole('button', { name: 'Catat penerimaan' }).click();
  await expect(rejection(page)).toContainText('paling jauh 72 jam');

  // Waktu 2 jam lalu dengan alasan diterima dan tersimpan.
  await form.getByLabel('Waktu kejadian (zona fasilitas)').fill(toFacilityLocal(new Date(Date.now() - 2 * 3_600_000), 'Asia/Jakarta'));
  await form.getByRole('button', { name: 'Catat penerimaan' }).click();
  const caseCode = await codeFrom(page, /Tray TR-0061 diterima sebagai kasus (KS-\d+)/);

  // Alasan pencatatan mundur ikut tercatat di audit.
  await loginAs(context, 'SUPERVISOR');
  await page.goto(`/cssd/audit?code=${caseCode}`);
  await expect(page.getByRole('region', { name: /kejadian/ }).last()).toContainText('Dicatat mundur: Jaringan putus 07.40 sampai 09.10.');
});

test('stok: paket tersedia bisa dipindah rak dan lokasinya berubah', async ({ page, context }) => {
  await loginAs(context, 'WAREHOUSE');
  await page.goto('/cssd/stock');

  const available = page.locator('section').filter({ has: page.getByRole('heading', { name: /Tersedia untuk distribusi/ }) });
  const code = (await available.locator('tbody th').first().innerText()).trim();

  const move = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Tempatkan atau pindah rak' }) });
  await move.getByLabel('Rak tujuan').selectOption({ label: 'RAK-B, Rak steril B' });
  await move.getByRole('checkbox', { name: code }).check();
  await move.getByRole('button', { name: 'Pindahkan' }).click();
  await expectSaved(page, '1 paket dipindah rak.');

  await expect(available.locator('tr').filter({ hasText: code })).toContainText('Rak steril B');
});
