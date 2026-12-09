// Fungsi produksi: login, akun, master, laporan, audit, backup. Berjalan terakhir
// (nama berawalan zz) karena mengubah data latihan.
import { expect, test } from '@playwright/test';
import { codeFrom, expectAccessible, expectNoHorizontalScroll, expectSaved, loginAs, rejection } from './helpers';

const DAY_MS = 24 * 60 * 60 * 1000;

function jakartaIsoDate(date: Date): string {
  const parts = new Intl.DateTimeFormat('en', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((item) => item.type === type)?.value ?? '';
  return `${part('year')}-${part('month')}-${part('day')}`;
}

test.describe.configure({ mode: 'serial' });

test('tanpa sesi semua halaman CSSD diarahkan ke login, lalu kembali ke tujuan', async ({ page }) => {
  await page.goto('/cssd/stock');
  await expect(page).toHaveURL(/\/login\?next=%2Fcssd%2Fstock/);
  await expectAccessible(page);
  await page.getByLabel('Username').fill('latihan.distribusi');
  await page.getByLabel('Kata sandi').fill('sandi-salah-2026');
  await page.getByRole('button', { name: 'Masuk' }).click();
  await expect(rejection(page)).toHaveText('Username atau kata sandi salah.');
  await page.getByLabel('Kata sandi').fill('LatihanE2E2026');
  await page.getByRole('button', { name: 'Masuk' }).click();
  await expect(page).toHaveURL(/\/cssd\/stock$/);
  await expect(page.getByText('Petugas Distribusi Latihan')).toBeVisible();

  await page.getByRole('button', { name: 'Keluar' }).click();
  await expect(page).toHaveURL(/\/login$/);
  await page.goto('/cssd');
  await expect(page).toHaveURL(/\/login/);
});

test('wizard pemasangan tertutup setelah aplikasi dipasang', async ({ page }) => {
  await page.goto('/setup');
  await expect(page).toHaveURL(/\/login/);
});

test('admin membuat akun; pengguna baru wajib mengganti kata sandi saat masuk', async ({ page, context }) => {
  await loginAs(context, 'ADMIN');
  await page.goto('/cssd/admin/users');
  await expectAccessible(page);
  const create = page.locator('form').filter({ has: page.getByRole('button', { name: 'Buat akun' }) });
  await create.getByLabel('Nama lengkap').fill('Rina Kusuma');
  await create.getByLabel('Username').fill('rina.kusuma');
  await create.getByLabel('Kata sandi awal (minimal 10, huruf dan angka)').fill('AwalRina2026');
  await create.getByLabel('Peran').selectOption({ label: 'Operator Penerimaan' });
  await create.getByRole('button', { name: 'Buat akun' }).click();
  await expectSaved(page, 'Akun rina.kusuma dibuat');

  await context.clearCookies();
  await page.goto('/login');
  await page.getByLabel('Username').fill('rina.kusuma');
  await page.getByLabel('Kata sandi').fill('AwalRina2026');
  await page.getByRole('button', { name: 'Masuk' }).click();
  await expect(page.getByRole('heading', { name: 'Ganti kata sandi awal' })).toBeVisible();
  await page.goto('/cssd/receiving');
  await expect(page).toHaveURL(/\/account\?wajib=1/);

  await page.getByLabel('Kata sandi saat ini').fill('AwalRina2026');
  await page.getByLabel('Kata sandi baru (minimal 10 karakter, huruf dan angka)').fill('RinaPribadi2026');
  await page.getByLabel('Ulangi kata sandi baru').fill('RinaPribadi2026');
  await page.getByRole('button', { name: 'Simpan kata sandi baru' }).click();
  await expect(page).toHaveURL(/\/cssd$/);
  await expect(page.getByText('Rina Kusuma')).toBeVisible();
});

test('admin menambah set dengan komponen, mendaftarkan tray, dan mengatur kebijakan', async ({ page, context }) => {
  await loginAs(context, 'ADMIN');
  await page.goto('/cssd/admin/sets');
  await expectAccessible(page);
  const form = page.locator('form').filter({ has: page.getByRole('button', { name: 'Tambah set' }) });
  await form.getByLabel('Kode set').fill('SET-HECTING');
  await form.getByLabel('Nama set').fill('Set Hecting');
  await form.getByLabel('Masa simpan steril (hari)').fill('14');
  await form.getByLabel('Nama komponen 1').fill('Needle holder');
  await form.getByRole('button', { name: 'Tambah komponen' }).click();
  await form.getByLabel('Nama komponen 2').fill('Gunting benang');
  await form.getByLabel('Jumlah Gunting benang').fill('2');
  await form.getByRole('button', { name: 'Tambah set' }).click();
  await expectSaved(page, 'Set SET-HECTING disimpan.');
  await expect(page.locator('.admin-row').filter({ hasText: 'SET-HECTING' })).toContainText('2 jenis, 3 buah, masa simpan 14 hari');

  const trayForm = page.locator('form').filter({ has: page.getByRole('button', { name: 'Daftarkan tray' }) });
  await trayForm.getByLabel('Kode tray (sesuai label fisik)').fill('TR-HCT-01');
  await trayForm.getByLabel('Jenis set').selectOption({ label: 'Set Hecting' });
  await trayForm.getByLabel('Unit pemilik').selectOption({ label: 'OK' });
  await trayForm.getByRole('button', { name: 'Daftarkan tray' }).click();
  await expectSaved(page, 'Tray TR-HCT-01 didaftarkan.');

  await page.goto('/cssd/admin');
  await expect(page.getByRole('heading', { name: 'Siap dipakai operasional' })).toBeVisible();
  const policy = page.locator('form').filter({ has: page.getByRole('button', { name: 'Simpan kebijakan suhu rendah' }) });
  await policy.getByLabel('Rujukan SOP atau IFU').fill('SOP-CSSD-09 rev 2');
  await policy.getByRole('button', { name: 'Simpan kebijakan suhu rendah' }).click();
  await expectSaved(page, 'Kebijakan bukti disimpan.');
});

test('admin tidak bisa melepas batch; mesin tidak layak kembali layak setelah pemeliharaan dan kualifikasi lulus', async ({
  page,
  context,
}) => {
  await loginAs(context, 'ADMIN');
  await page.goto('/cssd/batches/BT-0016');
  await expect(page.getByRole('button', { name: 'Setujui pelepasan' })).toHaveCount(0);
  await page.goto('/cssd/admin/locations');
  await expectAccessible(page);

  const row = page.locator('.handover__line').filter({ hasText: 'UAP-02' });
  await row.getByLabel('Alasan').fill('Kalibrasi tertunda');
  await row.getByRole('button', { name: 'Tandai tidak layak' }).click();
  await expectSaved(page, 'Mesin ditandai tidak layak pakai.');
  await expect(page.getByRole('link', { name: '1 mesin tidak layak pakai' })).toBeVisible();

  // Aktivasi ulang tanpa catatan pemeliharaan tetap ditolak server.
  const outRow = page.locator('.handover__line').filter({ hasText: 'UAP-02' });
  await outRow.getByLabel('Alasan').fill('Kalibrasi selesai');
  await outRow.getByRole('button', { name: 'Tandai layak pakai' }).click();
  await expect(rejection(page)).toContainText('belum punya catatan pemeliharaan dan kualifikasi ulang');
  await expect(page.getByRole('link', { name: '1 mesin tidak layak pakai' })).toBeVisible();

  // Jumlah siklus kualifikasi tidak punya nilai bawaan; diisi petugas sesuai SOP RS.
  await expect(outRow.getByLabel('Jumlah siklus kualifikasi')).toHaveValue('');
  await outRow.getByLabel('Pekerjaan pemeliharaan').fill('Ganti gasket pintu');
  await outRow.getByLabel('Jumlah siklus kualifikasi').fill('2');
  await outRow.getByLabel('Hasil kualifikasi ulang').selectOption('FAIL');
  await outRow.getByLabel('Catatan pemeliharaan (opsional)').fill('Siklus kedua gagal uji kebocoran');
  await outRow.getByRole('button', { name: 'Catat pemeliharaan' }).click();
  await expectSaved(page, 'kualifikasi ulang gagal');

  await outRow.getByLabel('Alasan').fill('Coba aktifkan setelah gagal');
  await outRow.getByRole('button', { name: 'Tandai layak pakai' }).click();
  await expect(rejection(page)).toContainText('Kualifikasi ulang terakhir mesin UAP-02 gagal');

  await outRow.getByLabel('Pekerjaan pemeliharaan').fill('Kalibrasi sensor dan uji kebocoran');
  await outRow.getByLabel('Jumlah siklus kualifikasi').fill('3');
  await outRow.getByLabel('Hasil kualifikasi ulang').selectOption('PASS');
  await outRow.getByRole('button', { name: 'Catat pemeliharaan' }).click();
  await expectSaved(page, 'bisa ditandai layak pakai');

  await outRow.getByLabel('Alasan').fill('Kalibrasi dan kualifikasi ulang selesai');
  await outRow.getByRole('button', { name: 'Tandai layak pakai' }).click();
  await expectSaved(page, 'Mesin ditandai layak pakai.');
  await expect(page.getByRole('link', { name: '1 mesin tidak layak pakai' })).toHaveCount(0);

  const history = page.getByRole('region', { name: 'Riwayat pemeliharaan' });
  await expect(history).toContainText('UAP-02');
  await expect(history).toContainText('3 siklus');
  await expect(history).toContainText('Lulus');
  await expect(history).toContainText('Gagal');
  await expectAccessible(page);
});

test('admin menandai mesin uap wajib uji Bowie-Dick, operator mencatat uji gagal lalu lulus, dan admin melepas penanda', async ({
  page,
  context,
}) => {
  await loginAs(context, 'ADMIN');
  await page.goto('/cssd/admin/locations');

  const uapRow = page.locator('.admin-row').filter({ has: page.getByRole('button', { name: 'Simpan UAP-02' }) });
  await uapRow.getByLabel('Wajib uji Bowie-Dick harian').check();
  await uapRow.getByRole('button', { name: 'Simpan UAP-02' }).click();
  await expectSaved(page, 'Mesin UAP-02 disimpan.');

  // Mesin suhu rendah tidak menampilkan penanda Bowie-Dick.
  const lowTempRow = page.locator('.admin-row').filter({ has: page.getByRole('button', { name: 'Simpan SR-01' }) });
  await expect(lowTempRow.getByLabel('Wajib uji Bowie-Dick harian')).toHaveCount(0);

  await loginAs(context, 'MACHINE');
  await page.goto('/cssd/batches');
  await expectAccessible(page);

  const bowieRegion = page.getByRole('region', { name: 'Uji Bowie-Dick harian' });
  const bdRow = bowieRegion.locator('.handover__line').filter({ hasText: 'UAP-02' });
  await expect(bdRow).toContainText('Belum diuji hari ini');

  // Uji gagal tanpa catatan ditolak server.
  await bdRow.getByRole('button', { name: 'Catat gagal' }).click();
  await expect(rejection(page)).toContainText('catatan');

  await bdRow.getByLabel('Catatan uji (wajib bila gagal)').fill('Pola indikator tidak seragam');
  await bdRow.getByRole('button', { name: 'Catat gagal' }).click();
  await expectSaved(page, 'Uji Bowie-Dick gagal dicatat');
  await expect(bdRow).toContainText('Gagal hari ini');

  await bdRow.getByLabel('Catatan uji (wajib bila gagal)').fill('Uji ulang seragam');
  await bdRow.getByRole('button', { name: 'Catat lulus' }).click();
  await expectSaved(page, 'Uji Bowie-Dick lulus dicatat');
  await expect(bdRow).toContainText('Lulus hari ini');

  const bdHistory = page.getByRole('region', { name: 'Riwayat uji Bowie-Dick' });
  await expect(bdHistory).toContainText('UAP-02');
  await expect(bdHistory).toContainText('Lulus');
  await expect(bdHistory).toContainText('Gagal');
  await expectAccessible(page);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/cssd/batches');
  await expectNoHorizontalScroll(page);

  await loginAs(context, 'ADMIN');
  await page.goto('/cssd/admin/locations');
  await expectNoHorizontalScroll(page);
  const uapRowAgain = page.locator('.admin-row').filter({ has: page.getByRole('button', { name: 'Simpan UAP-02' }) });
  await uapRowAgain.getByLabel('Wajib uji Bowie-Dick harian').uncheck();
  await uapRowAgain.getByRole('button', { name: 'Simpan UAP-02' }).click();
  await expectSaved(page, 'Mesin UAP-02 disimpan.');
  await page.reload();
  await expect(
    page
      .locator('.admin-row')
      .filter({ has: page.getByRole('button', { name: 'Simpan UAP-02' }) })
      .getByLabel('Wajib uji Bowie-Dick harian'),
  ).not.toBeChecked();
});

test('reviewer menahan batch dengan alasan lalu mencabut penahanan', async ({ page, context }) => {
  await loginAs(context, 'REVIEWER');
  await page.goto('/cssd/batches/BT-0016');
  const holdForm = page.locator('form').filter({ has: page.getByRole('button', { name: 'Tahan' }) });
  await holdForm.getByLabel('Alasan tahan atau tolak').fill('Kemasan basah saat diperiksa');
  await holdForm.getByRole('button', { name: 'Tahan' }).click();
  await expectSaved(page, 'Batch BT-0016 ditahan.');
  await page.getByLabel('Dasar keputusan').fill('Dikemas ulang, kemasan kering');
  await page.getByRole('button', { name: 'Cabut penahanan' }).click();
  await expectSaved(page, 'Penahanan batch BT-0016 dicabut.');
});

test('laporan menampilkan rasio dengan penyebut dan ekspor CSV tercatat di audit', async ({ page, context }) => {
  await loginAs(context, 'SUPERVISOR');
  await page.goto('/cssd/reports');
  await expectAccessible(page);
  await expect(page.getByRole('region', { name: 'Ketidaksesuaian' }).last()).toContainText(/\d+ dari \d+/);
  const download = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Unduh rincian per paket (CSV)' }).click();
  expect((await download).suggestedFilename()).toMatch(/^cssd-turnaround-.*\.csv$/);

  await page.goto('/cssd/audit?code=turnaround');
  await expectAccessible(page);
  await expect(page.getByRole('region', { name: /kejadian/ }).last()).toContainText('Data diekspor');
});

test('laporan ketepatan waktu permintaan menampilkan definisi, rincian per unit dengan penyebut, dan ekspor CSV teraudit', async ({
  page,
  context,
}) => {
  await loginAs(context, 'SUPERVISOR');
  // Permintaan pada workflow.spec.ts memakai neededBy bawaan = sekarang + 2 jam,
  // sehingga pukul 22.00-24.00 WIB jatuh besok; periode eksplisit mencakup besok di Asia/Jakarta.
  const now = new Date();
  const from = jakartaIsoDate(new Date(now.getTime() - 29 * DAY_MS));
  const to = jakartaIsoDate(new Date(now.getTime() + DAY_MS));
  const periodQuery = `from=${from}&to=${to}`;

  await page.goto(`/cssd/reports?${periodQuery}`);
  await expectAccessible(page);

  const timelinessRegion = page.getByRole('region', { name: 'Ketepatan waktu permintaan unit' });
  await expect(timelinessRegion).toBeVisible();
  await expect(timelinessRegion).toContainText('Pembilang adalah permintaan tidak dibatalkan');
  await expect(timelinessRegion).toContainText(/\d+ dari \d+/);

  const unitTable = page.getByRole('region', { name: 'Ketepatan waktu per unit' });
  await expect(unitTable).toContainText('OK');
  await expect(unitTable).toContainText(/\d+ dari \d+/);

  const exportLink = page.getByRole('link', { name: 'Unduh ketepatan waktu (CSV)' });
  await expect(exportLink).toHaveAttribute('href', `/api/v1/cssd/exports?kind=timeliness&${periodQuery}`);
  const download = page.waitForEvent('download');
  await exportLink.click();
  expect((await download).suggestedFilename()).toBe(`cssd-timeliness-${from}-${to}.csv`);

  await page.goto('/cssd/audit?code=timeliness');
  await expect(page.getByRole('region', { name: /kejadian/ }).last()).toContainText('Data diekspor');

  await loginAs(context, 'MACHINE');
  const forbidden = await context.request.get(`/api/v1/cssd/exports?kind=timeliness&${periodQuery}`);
  expect(forbidden.status()).toBe(403);
});

test('dasbor tren bulanan menampilkan grafik, alternatif tabel dengan penyebut, ekspor teraudit dan lulus aksesibilitas', async ({
  page,
  context,
}) => {
  await loginAs(context, 'SUPERVISOR');
  await page.goto('/cssd/reports');
  await expectAccessible(page);

  const trendRegion = page.getByRole('region', { name: 'Tren bulanan', exact: true });
  await expect(trendRegion).toBeVisible();
  await expect(trendRegion.getByRole('img', { name: /Grafik tren bulanan Dekontaminasi gagal/ })).toBeVisible();

  const trendTableRegion = page.getByRole('region', { name: 'Tabel data tren bulanan' });
  await expect(trendTableRegion.locator('tbody tr')).toHaveCount(6);
  await expect(trendTableRegion).toContainText(/\d+ dari \d+/);
  await expect(trendTableRegion).toContainText('Tidak ada data');

  await trendRegion.getByRole('link', { name: '3 bulan' }).click();
  await expect(page).toHaveURL(/trend=3/);
  await expect(page.getByRole('region', { name: 'Tabel data tren bulanan' }).locator('tbody tr')).toHaveCount(3);
  await expectAccessible(page);

  const download = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Unduh tren bulanan (CSV)' }).click();
  expect((await download).suggestedFilename()).toMatch(/^cssd-trend-.*\.csv$/);

  await page.goto('/cssd/audit?code=trend');
  await expect(page.getByRole('region', { name: /kejadian/ }).last()).toContainText('Data diekspor');

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/cssd/reports');
  await expectNoHorizontalScroll(page);

  await loginAs(context, 'MACHINE');
  const forbidden = await context.request.get('/api/v1/cssd/exports?kind=trend');
  expect(forbidden.status()).toBe(403);
});

test('peringatan segera kedaluwarsa: tanpa ambang menyebut Master, lalu diatur di Master, terlihat di dasbor supervisor dan Stok', async ({
  page,
  context,
}) => {
  // Tanpa ambang di Master: layar menyebut apa yang harus diisi, tidak menebak angka.
  await loginAs(context, 'SUPERVISOR');
  await page.goto('/cssd/reports');
  const reportWarning = page.getByRole('region', { name: 'Peringatan kedaluwarsa stok' });
  await expect(reportWarning).toContainText('Atur ambang peringatan kedaluwarsa di Master');

  await loginAs(context, 'WAREHOUSE');
  await page.goto('/cssd/stock');
  await expectAccessible(page);
  await expect(page.getByText('Atur ambang peringatan kedaluwarsa di Master')).toBeVisible();

  // Admin mengatur ambang 30 hari di Master dan perubahan tercatat di audit.
  await loginAs(context, 'ADMIN');
  await page.goto('/cssd/admin');
  await expectAccessible(page);
  const facilityForm = page.locator('form').filter({ has: page.getByRole('button', { name: 'Simpan fasilitas' }) });
  await facilityForm.getByLabel('Ambang peringatan kedaluwarsa (hari)').fill('30');
  await facilityForm.getByRole('button', { name: 'Simpan fasilitas' }).click();
  await expectSaved(page, 'Data fasilitas disimpan.');

  await page.goto('/cssd/audit?code=LATIHAN');
  await expect(page.getByRole('region', { name: /kejadian/ }).last()).toContainText('ambang peringatan kedaluwarsa 30 hari');

  // Dasbor supervisor menampilkan jumlah paket segera kedaluwarsa dan tertaut ke daftar di Stok.
  await loginAs(context, 'SUPERVISOR');
  await page.goto('/cssd/reports');
  await expectAccessible(page);
  const warningCard = page.getByRole('region', { name: 'Peringatan kedaluwarsa stok' });
  await expect(warningCard).toContainText(/[1-9]\d* paket/);
  await expect(warningCard).toContainText('Perlu dipakai duluan');
  await warningCard.getByRole('link', { name: /Lihat daftar segera kedaluwarsa di Stok/ }).click();

  await expect(page).toHaveURL(/\/cssd\/stock\?filter=expiring$/);
  await expectAccessible(page);
  await expect(page.getByRole('link', { name: /Segera kedaluwarsa/ })).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('region', { name: /Tersedia untuk distribusi/ }).last()).toContainText(/Kedaluwarsa dalam \d+ hari/);
});

test('auditor membaca audit dan status rantai tetapi tidak bisa membuka Master', async ({ page, context }) => {
  await loginAs(context, 'AUDITOR');
  await page.goto('/cssd/audit');
  await expect(page.getByRole('heading', { level: 1, name: 'Audit' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Status rantai audit' })).toContainText('Rantai hash audit utuh');
  await expectAccessible(page);
  await page.goto('/cssd/admin');
  await expect(page.getByRole('heading', { name: 'Halaman ini bukan untuk peran Anda' })).toBeVisible();
});

test('admin membuat backup, melihat status verifikasi, dan bisa mengunduhnya', async ({ page, context }) => {
  await loginAs(context, 'ADMIN');
  await page.goto('/cssd/admin/backup');
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Buat backup' }).click();
  const name = await codeFrom(page, /Backup (cssd-\d{8}-\d{6}-manual\.db) dibuat/);
  await expect(page.getByRole('region', { name: 'Status backup terakhir' })).toContainText('Berhasil');
  await expect(page.locator('tr').filter({ hasText: name })).toContainText('Berhasil');
  const download = page.waitForEvent('download');
  await page.locator('tr').filter({ hasText: name }).getByRole('link', { name: 'Unduh' }).click();
  expect((await download).suggestedFilename()).toBe(name);
});

test('endpoint kesehatan terbuka tanpa sesi dan rute lain tetap terlindungi', async ({ context }) => {
  const healthResponse = await context.request.get('/api/health');
  expect([200, 503]).toContain(healthResponse.status());
  const body = (await healthResponse.json()) as Record<string, unknown>;
  expect(['ok', 'degraded']).toContain(body.status);
  expect(Object.keys(body).sort()).toEqual(['backupAgeHours', 'database', 'restoreTestAgeHours', 'status']);

  const protectedApi = await context.request.get('/api/v1/cssd/queue');
  expect(protectedApi.status()).toBe(401);

  const protectedPage = await context.request.get('/cssd/admin/backup', { maxRedirects: 0 });
  expect([302, 307]).toContain(protectedPage.status());
});

test('peran tanpa hak tidak bisa mengunduh backup lewat URL', async ({ context }) => {
  await loginAs(context, 'REVIEWER');
  const response = await context.request.get('/api/v1/cssd/backup/cssd-20260101-000000-manual.db');
  expect(response.status()).toBe(403);
});
