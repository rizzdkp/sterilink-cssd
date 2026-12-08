# Naskah UAT per peran

Naskah ini dipakai pemilik layanan rumah sakit untuk menjalankan **UAT per peran**, bagian dari gerbang **G5** di [PRD-MASTER bagian 8](PRD-MASTER.md). Dokumen ini tidak menandai G1–G5 lulus dan tidak menyatakan aplikasi siap go-live; keputusan itu milik rumah sakit.

Setiap skenario merujuk **ID requirement PRD** (P-01 sampai P-18) dan **tes otomatis** yang sudah membuktikannya. Skenario yang belum punya tes E2E ditandai **Belum ada tes E2E** dan dicatat di [bagian 6](#6-skenario-tanpa-tes-e2e).

## 1. Cara memakai naskah ini

1. Siapkan satu server uji dengan build yang akan dinilai, terpisah dari produksi.
2. Muat data latihan ke database **kosong**:

   ```bash
   CSSD_TRAINING_PASSWORD="<sandi latihan pilihan Anda>" pnpm db:seed:training
   ```

   Sandi minimal 10 karakter dan memuat huruf serta angka. Jangan pakai sandi produksi.
3. Jalankan skenario sesuai urutan peran di bawah. Urutan penting: data latihan dipakai bersama, dan beberapa skenario mengubah stok.
4. Isi kolom **Hasil RS / Paraf / Tanggal** dengan tangan. Kolom itu sengaja kosong.
5. Bila satu langkah gagal, hentikan skenario itu, catat langkah dan pesan yang muncul apa adanya, lalu lanjutkan ke skenario lain. Jangan memperbaiki data di tengah skenario.

Semua teks antarmuka berbahasa Indonesia. Nama akun latihan berawalan `latihan.`.

## 2. Akun latihan

| Peran | Username | Unit |
| --- | --- | --- |
| Admin CSSD | `latihan.admin` | — |
| Operator Penerimaan | `latihan.penerimaan` | — |
| Operator Pengemasan | `latihan.pengemasan` | — |
| Operator Mesin | `latihan.mesin` | — |
| Reviewer Mutu | `latihan.reviewer` | — |
| Petugas Distribusi | `latihan.distribusi` | — |
| Petugas Unit | `latihan.unit.ok` | OK |
| Petugas Unit | `latihan.unit.vk` | VK |
| Supervisor CSSD | `latihan.supervisor` | — |
| Auditor | `latihan.auditor` | — |

Semua akun memakai sandi yang diisi di `CSSD_TRAINING_PASSWORD`.

## 3. Data latihan yang tersedia

| Benda | Nilai | Dipakai untuk |
| --- | --- | --- |
| Batch | `BT-0010` sampai `BT-0021` | Antrean, batch, laporan |
| Batch menunggu bukti | `BT-0021` (6 paket `PK-0047`–`PK-0052`) | Gerbang pelepasan, pengemasan ulang |
| Batch siap telaah | `BT-0016`, `BT-0015` | Tahan, tolak, lepas |
| Batch berjalan | `BT-0018`, `BT-0017`, `BT-0013` | Muatan dan siklus |
| Batch dilepas | `BT-0020`, `BT-0019`, `BT-0014` | Stok, distribusi, recall |
| Tray kosong di unit | `TR-0061` dan seterusnya | Penerimaan tray baru |
| Rak | `RAK-A` (Rak steril A), `RAK-B` (Rak steril B) | Penempatan dan pindah rak |
| Mesin | `UAP-01`, `UAP-02` (uap), `SR-01` (suhu rendah) | Muatan dan kelayakan |
| Set | `Set Bedah Mayor`, `Set Bedah Minor`, `Set Ortopedi`, `Set Persalinan`, `Instrumen THT`, `Set Urologi`, `Set Bedah Anak`, `Set Ginekologi`, `Instrumen Laparoskopi`, `Set Katarak`, `Set Bedah Umum`, `Set Luka` | Permintaan, inspeksi |
| Unit | `OK`, `VK`, `THT`, `IBS`, `Mata`, `Poli Bedah` | Lingkup unit |

Semua batch latihan berlabel **Data latihan** dan bukan kejadian nyata. Tidak ada identitas pasien di data ini.

## 4. Peta bukti otomatis

Dua rangkaian tes membuktikan perilaku yang sama yang diuji manual di sini:

- **I** = `tests/integration/*.test.ts` (Vitest, SQLite nyata)
- **E** = `tests/e2e/*.spec.ts` (Playwright terhadap build produksi)

| Berkas | Isi |
| --- | --- |
| `tests/integration/workflow.test.ts` | T02–T07, P-05, P-06, P-09, P-11, P-18 |
| `tests/integration/accounts.test.ts` | P-02, P-03 |
| `tests/integration/backup-health.test.ts` | P-17 |
| `tests/integration/manifest.test.ts` | P-07 manifest retur |
| `tests/integration/recipe.test.ts` | P-04 versi resep |
| `tests/integration/reports-trend.test.ts` | P-15 dasbor tren |
| `tests/integration/queue.test.ts` | Antrean |
| `tests/unit/params.test.ts`, `tests/unit/status.test.ts` | Validasi parameter, proyeksi status |
| `tests/e2e/workflow.spec.ts` | Alur lintas peran T02–T07 |
| `tests/e2e/zz-manifest.spec.ts` | Manifest retur: unit membuat, penerimaan menerima per baris dan menutup yang tidak tiba |
| `tests/e2e/zz-production.spec.ts` | Login, akun, master, laporan, audit, backup |
| `tests/e2e/queue.spec.ts` | Antrean, aksesibilitas, reflow |

Menjalankan ulang seluruh bukti otomatis:

```bash
pnpm check
```

```bash
pnpm build && pnpm test:e2e
```

## 5. Skenario per peran

Kolom **Bukti** memakai singkatan: `E` = tes Playwright (`tests/e2e`), `I` = tes Vitest (`tests/integration`), `—` = belum ada tes otomatis. Kolom terakhir sengaja kosong untuk diisi rumah sakit.

### 5.1 Admin CSSD

Masuk sebagai `latihan.admin`.

| Langkah | Data latihan | Hasil diharapkan | PRD | Bukti | Hasil RS / paraf / tanggal |
| --- | --- | --- | --- | --- | --- |
| Buka `/setup` di peramban | — | Dialihkan ke halaman masuk; wizard pemasangan tidak bisa dibuka lagi | P-01 | E: wizard pemasangan tertutup | |
| Masuk dengan sandi latihan, lalu tekan **Keluar** | `latihan.admin` | Masuk ke dasbor, nama dan peran tampil; setelah keluar, halaman CSSD kembali meminta masuk | P-02 | E: tanpa sesi semua halaman CSSD diarahkan ke login | |
| Buka **Master**, **Akun**; buat akun baru dengan sandi awal | Nama `Uji Petugas`, username `uji.petugas`, sandi `AwalUji2026` | Akun dibuat dan muncul di daftar; saat akun itu masuk pertama kali, aplikasi memaksa ganti sandi sebelum halaman lain terbuka | P-03 | E: admin membuat akun | |
| Buka **Master**, **Set**; tambah set dengan dua komponen dan masa simpan | Kode `SET-UAT`, masa simpan 14 hari | Set tersimpan dengan ringkasan jumlah komponen dan masa simpan | P-04 | E: admin menambah set | |
| Daftarkan tray untuk set baru, pilih unit pemilik | Kode tray `TR-UAT-01`, unit OK | Tray terdaftar; kode tray fisik dipakai apa adanya | P-04 | E: admin menambah set | |
| Buka **Master** utama; isi rujukan SOP pada kebijakan suhu rendah lalu simpan | `SOP-CSSD-UAT rev 1` | Kebijakan tersimpan; daftar kesiapan berubah menjadi "Siap dipakai operasional" bila semua terisi | P-05 | E: admin menambah set | |
| Buka **Master**, **Lokasi**; tandai mesin tidak layak lalu layak kembali | `UAP-02`, alasan "Kalibrasi tertunda" | Mesin berstatus tidak layak dan tidak bisa dipilih untuk muatan; setelah ditandai layak, bisa dipilih lagi | P-10 | E: mesin bisa ditandai tidak layak lalu layak | |
| Buka batch `BT-0016` | `BT-0016` | Tombol **Setujui pelepasan** tidak ada untuk admin; admin tidak boleh melepas paket | P-10 | E: admin tidak bisa melepas batch | |
| Buka **Master**, **Backup**; buat backup lalu unduh | — | Backup baru berstatus **Berhasil**, bisa diunduh, dan unduhan tercatat di audit | P-17 | E: admin membuat backup | |
| Coba buka halaman stok dan tekan **Pindahkan** atau **Tarik paket kedaluwarsa** | — | Tombol pengelolaan stok tidak muncul untuk admin (admin tidak memproses paket) | — | I: peran tanpa hak eksplisit | |

### 5.2 Petugas Unit

Masuk sebagai `latihan.unit.ok`. Unit VK memakai `latihan.unit.vk` untuk skenario lingkup.

| Langkah | Data latihan | Hasil diharapkan | PRD | Bukti | Hasil RS / paraf / tanggal |
| --- | --- | --- | --- | --- | --- |
| Buka `/cssd` (antrean CSSD) | — | Dialihkan ke **Distribusi**; halaman batch menampilkan "Halaman ini bukan untuk peran Anda" | P-12 | E: peran unit tidak bisa membuka antrean | |
| Buka **Permintaan**; minta 1 set, prioritas Mendesak, dibutuhkan 2 jam lagi | `Set Bedah Mayor` | Permintaan dibuat dengan kode `RQ-…` dan status terbuka | P-06 | E: petugas unit OK meminta set | |
| Buka **Distribusi**; terima paket yang dikirim untuk unit OK | Paket dari skenario distribusi | Paket berstatus diterima atas nama unit OK | P-12 | E: petugas unit menerima paket | |
| Tekan **Catat digunakan** pada paket yang sama | — | Paket berstatus digunakan; riwayat pelacakan menampilkan nama pelaku | P-12, P-14 | E: petugas unit menerima paket | |
| Sebagai `latihan.unit.vk`, coba konfirmasi paket milik unit OK | — | Ditolak: lingkup unit dijaga di server | P-12 | I: T06 lingkup unit | |
| Buka **Manifest Retur**; centang tray kotor unit OK, isi jumlah komponen, kirim | Tray `TR-0061` dan seterusnya, jumlah `6` | Manifest dibuat (`RT-…`); tiap baris berstatus **Belum diterima** | P-07 | E: petugas unit membuat manifest retur | |
| Batalkan permintaan yang masih terbuka | — | Permintaan berstatus batal; unit lain tidak bisa membatalkannya | P-06 | I: P-06 permintaan unit | |

### 5.3 Operator Penerimaan

Masuk sebagai `latihan.penerimaan`.

| Langkah | Data latihan | Hasil diharapkan | PRD | Bukti | Hasil RS / paraf / tanggal |
| --- | --- | --- | --- | --- | --- |
| Buka **Penerimaan**; catat tray dengan jumlah aktual berbeda dari isi set, tanpa catatan | Tray `TR-0060`, unit OK, jumlah `14` | Ditolak dengan pesan "berbeda dari harapan 15"; isian tetap ada untuk dikoreksi | P-07 | E: operator penerimaan menerima tray | |
| Isi kolom kondisi/selisih lalu simpan lagi dengan jumlah `15` | Tray `TR-0060` | Kasus baru dibuat (`KS-…`), tercatat atas nama operator | P-07 | E: operator penerimaan menerima tray | |
| Catat tray yang sama sekali lagi | Tray `TR-0060` | Ditolak: satu proses aktif per tray | P-07 | I: T05 | |
| Tekan **Dekontaminasi lulus** pada kasus tadi | — | Kasus lanjut ke inspeksi | P-07 | E: operator penerimaan menerima tray | |
| Catat penerimaan dengan **Gagal** pada kasus lain | Tray kosong berikutnya | Percobaan gagal tetap tersimpan dan terlihat di riwayat kasus | P-07 | I: T05 | |
| Buka bagian **Kejadian sudah lewat?**, isi waktu 2 jam lalu tanpa alasan | — | Ditolak: pencatatan waktu lampau wajib alasan | P-18 | E: pencatatan mundur penerimaan; I: P-18 | |
| Isi waktu 2 jam lalu **dengan** alasan | "Jaringan putus 07.40 sampai 09.10" | Kasus tersimpan dengan waktu kejadian lampau dan alasannya; waktu pencatatan server tetap terpisah | P-18 | E: pencatatan mundur penerimaan | |
| Isi waktu 80 jam lalu | — | Ditolak: batas 72 jam, dengan arahan prosedur koreksi supervisor | P-18 | E: pencatatan mundur penerimaan | |
| Buka **Manifest Retur**; terima satu baris dengan jumlah aktual berbeda dari yang dinyatakan unit, tanpa catatan | Manifest `RT-…` dari 5.2 | Ditolak: selisih wajib catatan | P-07 | E: operator penerimaan menerima tray dari manifest | |
| Isi catatan selisih lalu terima lagi | `RT-…` | Kasus baru terbuka dari baris manifest; baris berstatus **Diterima** | P-07 | E: operator penerimaan menerima tray dari manifest | |
| Pada baris lain, isi alasan lalu tekan **Tray tidak tiba** | `RT-…` | Baris ditutup dengan alasan; bila baris terakhir, manifest berstatus **Selesai** | P-07 | E: operator penerimaan menutup tray yang tidak tiba | |
| Coba buat paket atau kirim paket | — | Tidak ada tombol; peran penerimaan tidak bisa mengemas atau mengirim | P-12 | I: T06 peran | |

### 5.4 Operator Pengemasan

Masuk sebagai `latihan.pengemasan`. Lanjutkan kasus dari 5.3.

| Langkah | Data latihan | Hasil diharapkan | PRD | Bukti | Hasil RS / paraf / tanggal |
| --- | --- | --- | --- | --- | --- |
| Buka **Penerimaan**; pada checklist komponen, ubah satu kondisi menjadi **Rusak** tanpa catatan lalu simpan | Komponen `Needle holder` | Ditolak dan pesan menyebut nama komponen yang bermasalah | P-08 | E: operator pengemasan menginspeksi per komponen | |
| Kembalikan kondisi ke **Baik** lalu simpan | — | Inspeksi lulus; kasus siap dikemas | P-08 | E: operator pengemasan menginspeksi per komponen | |
| Isi lot kemasan lalu tekan **Buat paket** | Lot `LOT-UAT-01` | Paket baru dibuat (`PK-…`), satu paket per tray | P-09 | E: operator pengemasan mengemas | |
| Buka **Cetak label** | — | Label Code 128 tampil dengan kode paket | P-09 | E: operator pengemasan mencetak label | |
| Tekan **Cetak label** dua kali | — | Penghitung cetak naik; cetak ulang tidak membuat paket baru dan tercatat di audit | P-09 | E: operator pengemasan mencetak label | |
| Coba jalankan siklus atau lepas batch | — | Tidak ada tombol; peran pengemasan tidak bisa memuat atau melepas | P-10 | I: T06 peran | |

### 5.5 Operator Mesin

Masuk sebagai `latihan.mesin`.

| Langkah | Data latihan | Hasil diharapkan | PRD | Bukti | Hasil RS / paraf / tanggal |
| --- | --- | --- | --- | --- | --- |
| Buka **Batch**; pilih mesin `UAP-01`, centang paket dari 5.4, tekan **Susun muatan** | `UAP-01`, paket `PK-…` | Muatan baru dibuat (`BT-…`) | P-10 | E: operator mesin menyusun muatan | |
| Coba pilih mesin yang ditandai tidak layak | `UAP-02` saat tidak layak | Mesin tidak bisa dipilih untuk muatan | P-10 | I: T06 mesin tidak layak | |
| Buka muatan, tekan **Mulai siklus** lalu **Catat siklus selesai** | — | Status berubah berurutan; waktu mulai dan selesai tersimpan | P-10 | E: operator mesin menjalankan siklus | |
| Isi bukti fisik, kimia dan biologis pada tiga formulir, tekan **Memenuhi** | Sumber `Catatan mesin` | Tiap bukti berstatus memenuhi dan tercatat atas nama pelaku | P-10 | E: operator mesin mencatat bukti | |
| Periksa tombol **Setujui pelepasan** | — | Tidak ada; operator mesin tidak bisa melepas batch yang ia jalankan | P-10 | E: operator mesin menyusun muatan | |
| Coba masukkan paket yang sudah dimuat ke muatan lain | — | Ditolak | P-10 | I: T04 paket sudah dimuat | |

### 5.6 Reviewer Mutu

Masuk sebagai `latihan.reviewer`.

| Langkah | Data latihan | Hasil diharapkan | PRD | Bukti | Hasil RS / paraf / tanggal |
| --- | --- | --- | --- | --- | --- |
| Buka batch `BT-0021` | `BT-0021` | Muncul "Belum bisa dilepas: Hasil indikator biologis belum tercatat."; tombol lepas tidak bisa dipakai | P-10 | E: reviewer tidak bisa melepas BT-0021 | |
| Buka batch dari 5.5 lalu tekan **Setujui pelepasan** | Batch `BT-…` | Batch dilepas; paketnya masuk stok dengan tanggal kedaluwarsa dari masa simpan set | P-09, P-10 | E: reviewer melepas batch baru | |
| Buka `BT-0016`; isi alasan lalu tekan **Tahan** | Alasan "Kemasan basah saat diperiksa" | Batch ditahan; alasannya tampil di status | P-10 | E: reviewer menahan batch | |
| Isi dasar keputusan lalu tekan **Cabut penahanan** | "Dikemas ulang, kemasan kering" | Penahanan dicabut dan tercatat | P-10 | E: reviewer mencabut penahanan | |
| Catat hasil indikator **Gagal** pada batch yang sudah dilepas | Batch dari langkah 2 | Batch dan seluruh paketnya ditahan kembali | P-10 | I: T03 hasil gagal setelah pelepasan | |
| Coba lepas batch yang Anda sendiri jalankan | — | Ditolak: pemisahan tugas | P-10 | I: T03 peran tanpa hak eksplisit | |

### 5.7 Petugas Distribusi

Masuk sebagai `latihan.distribusi`.

| Langkah | Data latihan | Hasil diharapkan | PRD | Bukti | Hasil RS / paraf / tanggal |
| --- | --- | --- | --- | --- | --- |
| Buka **Permintaan**; pada permintaan dari 5.2 tekan **Penuhi dari stok** | `RQ-…` | Halaman menampilkan bagian **Reservasi paket untuk `RQ-…`** berisi paket yang bisa direservasi | P-06, P-12 | E: petugas distribusi memenuhi permintaan | |
| Centang satu paket lalu tekan **Reservasi paket terpilih** | Paket `PK-…` | Paket berstatus **Direservasi**; pesan "1 paket direservasi"; paket itu hilang dari daftar tersedia untuk permintaan lain | P-06, P-12 | E: petugas distribusi memenuhi permintaan; I: satu pemenang reservasi | |
| Tekan **Lepas semua reservasi** | Paket yang baru direservasi | Pesan "1 reservasi dilepas. Paket kembali tersedia."; paket muncul lagi di daftar yang bisa direservasi | P-06 | I: reservasi ditolak untuk paket kedaluwarsa, diblokir recall, atau tanpa hak | |
| Centang paket yang sama lagi lalu tekan **Reservasi paket terpilih** | Paket `PK-…` | Paket berstatus **Direservasi** lagi, siap dikirim | P-06 | E: petugas distribusi memenuhi permintaan | |
| Centang paket hasil reservasi lalu tekan **Catat pengiriman** | Paket `PK-…` | Serah terima dibuat (`ST-…`); permintaan berstatus **Terpenuhi** | P-12 | E: petugas distribusi memenuhi permintaan | |
| Batalkan permintaan yang masih punya reservasi | `RQ-…` | Reservasi dilepas otomatis; paket bisa direservasi permintaan lain | P-06 | I: satu pemenang: paket yang direservasi tidak bisa dipegang permintaan lain | |
| Kirim paket tanpa permintaan ke unit VK | Paket dari stok | Serah terima dibuat tanpa permintaan | P-12 | I: T02, T06 | |
| Coba kirim paket kedaluwarsa, ditahan atau diblokir | Paket pada daftar "Kedaluwarsa di rak" atau "Ditahan" | Paket tidak bisa dipilih untuk dikirim | P-12 | I: P-09 dan P-11 | |
| Buka **Stok Steril**; pilih rak tujuan `RAK-B`, centang satu paket, tekan **Pindahkan** | `RAK-B` | Paket pindah rak; lokasi baru tampil di tabel | P-11 | E: paket dipindah rak | |
| Pada daftar "Kedaluwarsa di rak", tekan **Tarik paket kedaluwarsa** | — | Paket keluar dari ketersediaan dan siap diterima kembali sebagai kasus baru | P-11 | I: P-09 dan P-11 | |
| Dua petugas mengirim paket yang sama bersamaan | — | Hanya satu yang berhasil; yang lain ditolak | P-12 | I: T04 satu pemenang | |

### 5.8 Supervisor CSSD

Masuk sebagai `latihan.supervisor`.

| Langkah | Data latihan | Hasil diharapkan | PRD | Bukti | Hasil RS / paraf / tanggal |
| --- | --- | --- | --- | --- | --- |
| Buka **Pelacakan**, cari kode paket dari 5.7 | Paket `PK-…` | Riwayat lengkap: paket dibuat, label dicetak, batch dilepas, paket diterima unit, paket digunakan; setiap baris menyebut nama pelaku | P-14 | E: supervisor menelusuri | |
| Cari kode batch, tray dan kasus | `BT-0021`, `TR-…`, `KS-…` | Hasil pencarian membuka riwayat masing-masing | P-14 | E: supervisor menelusuri | |
| Buka batch `BT-0021`; isi sebab recall lalu tekan **Buka recall dan blokir paket** | "Hasil BI terlambat tidak memenuhi" | Recall dibuat (`RC-…`); semua paket batch diblokir seketika | P-13 | E: supervisor menutup recall | |
| Buka recall; tandai satu paket **Sudah digunakan** tanpa catatan | — | Ditolak: tindak lanjut wajib catatan | P-13 | E: supervisor menutup recall | |
| Isi catatan tindak lanjut untuk tiap paket | "Eskalasi ke PPI untuk penilaian pasien" | Tiap paket punya tindak lanjut sendiri | P-13 | E: supervisor menutup recall | |
| Tutup recall tanpa CAPA | — | Ditolak: penutupan wajib CAPA | P-13 | I: T07 | |
| Tutup recall dengan CAPA | — | Recall tertutup; paket yang ditarik masuk proses ulang | P-13 | E: supervisor menutup recall | |
| Buka **Laporan**; periksa volume, waktu putar median dan p90, ketidaksesuaian | Periode 30 hari terakhir | Setiap rasio menampilkan pembilang dan penyebut; periode memakai zona fasilitas | P-15 | E: laporan menampilkan rasio | |
| Unduh rincian per paket (CSV) lalu buka **Audit** dengan kode `turnaround` | — | Berkas CSV terunduh; kejadian "Data diekspor" muncul di audit | P-15 | E: laporan menampilkan rasio | |
| Ubah rentang tren menjadi 3 bulan lalu unduh CSV tren | — | Grafik dan tabel tren berubah; ekspor tercatat di audit | P-15 | E: dasbor tren bulanan | |
| Buka **Audit**; saring per kode, pelaku dan periode | — | Hasil saringan sesuai; audit tidak bisa diubah atau dihapus | P-16 | E: laporan menampilkan rasio | |

### 5.9 Auditor

Masuk sebagai `latihan.auditor`.

| Langkah | Data latihan | Hasil diharapkan | PRD | Bukti | Hasil RS / paraf / tanggal |
| --- | --- | --- | --- | --- | --- |
| Buka **Audit** | — | Daftar kejadian terbaca dengan filter | P-16 | E: auditor membaca audit | |
| Buka **Laporan** dan unduh CSV | — | Ekspor berhasil dan tercatat di audit | P-15, P-16 | E: auditor membaca audit | |
| Buka **Master** | — | Ditolak: "Halaman ini bukan untuk peran Anda" | P-16 | E: auditor tidak bisa membuka Master | |
| Buka **Stok** dan **Batch**, coba tekan tombol aksi | — | Halaman terbaca, tetapi tidak ada tombol mutasi | — | I: peran tanpa hak eksplisit | |
| Coba unduh berkas backup lewat URL langsung | — | Ditolak 403 | P-17 | E: peran tanpa hak tidak bisa mengunduh backup | |

### 5.10 Pemeriksaan lintas peran

| Langkah | Data latihan | Hasil diharapkan | PRD | Bukti | Hasil RS / paraf / tanggal |
| --- | --- | --- | --- | --- | --- |
| Buka `/api/health` tanpa sesi | — | Status `ok` atau `degraded` beserta umur backup dan status database | P-17 | E: endpoint kesehatan | |
| Buka `/api/v1/cssd/queue` tanpa sesi | — | Ditolak 401 | P-02 | E: endpoint kesehatan | |
| Buka `/cssd/admin/backup` tanpa sesi | — | Dialihkan ke login (302/307) | P-02 | E: endpoint kesehatan | |
| Buka aplikasi pada lebar 390, 1024, 1280 dan 1440 px | — | Tidak ada gulir mendatar; antrean dan detail batch tetap terbaca | NFR | E: reflow | |
| Jalankan pemeriksaan aksesibilitas pada halaman utama tiap peran | — | Tidak ada pelanggaran serius atau kritis WCAG 2.2 AA | NFR | E: aksesibilitas antrean, dasbor tren | |
| Buka `BT-0021` dan periksa label status | — | Status selalu berupa teks, bukan hanya warna | NFR | E: aksesibilitas antrean | |

## 6. Skenario tanpa tes E2E

Kriteria selesai issue #7 meminta setiap skenario merujuk tes E2E yang membuktikannya, dan skenario yang belum punya tes dicatat. Status saat naskah ini ditulis:

| Skenario | PRD | Tes yang ada | Keputusan |
| --- | --- | --- | --- |
| Pencatatan mundur lewat layar Penerimaan | P-18 | Integrasi `workflow.test.ts` | **Tes E2E ditambahkan**: `tests/e2e/x-uat-gaps.spec.ts` |
| Pindah rak lewat layar Stok | P-11 | Integrasi `workflow.test.ts` | **Tes E2E ditambahkan**: `tests/e2e/x-uat-gaps.spec.ts` |
| Manifest retur multi-tray dari unit | P-07 | Integrasi `manifest.test.ts`, E2E `tests/e2e/zz-manifest.spec.ts` | **Tes E2E ditambahkan**: layar unit dan penerimaan ada (PR #26) |
| Tanpa kebijakan metode, siklus tidak bisa diselesaikan | P-05 | Integrasi `workflow.test.ts` | **Belum ada issue**: butuh metode tanpa kebijakan di data latihan, sedangkan seed mengisi kebijakan untuk kedua metode |
| Reservasi paket untuk permintaan | P-06, P-12 | Integrasi `workflow.test.ts`, E2E `workflow.spec.ts` | **Selesai**: #5 masuk lewat `5dc26ba`, diuji di 5.7 |
| Notifikasi recall otomatis ke unit | P-13 | Belum ada kode | **Belum ada issue**: backlog `docs/HANDOFF.md`, kanal notifikasi diputuskan RS |
| Lampiran bukti siklus (cetakan mesin, foto BI) | P-10 | Belum ada kode | **Belum ada issue**: backlog `docs/HANDOFF.md` |

Skenario tanpa tes otomatis **tetap diuji manual** di naskah ini dan hasilnya diisi rumah sakit; kolom **Bukti** ditulis "—".

Skenario bertanda **Belum ada issue** perlu dibuatkan issue oleh pemilik area sebelum dikerjakan: satu issue, satu PR, sesuai `docs/HANDOFF.md`.

## 7. Batas yang bukan tugas aplikasi

Bagian ini tidak diuji lewat aplikasi dan tetap milik rumah sakit (PRD bagian 8, AGENTS.md batas 7):

| Gerbang | Yang harus disiapkan rumah sakit | Tempat |
| --- | --- | --- |
| G1 | Fasilitas, unit, peran dan akun petugas sungguhan | Wizard dan Master |
| G2 | SOP/IFU per metode, masa simpan per set, isi set | Master: Kebijakan, Set |
| G3 | Server, jaringan, HTTPS, scanner dan printer label diuji pada label nyata | README bagian Pemasangan |
| G4 | Retensi data, akses ekspor, kebutuhan integrasi RME | Peran Auditor, ekspor |
| G5 | UAT per peran (dokumen ini), uji restore backup, pelatihan, tanda tangan peluncuran | Data latihan, halaman Backup |

Uji restore backup dilakukan ke server terpisah, bukan di server yang sedang diuji UAT. Langkahnya tertulis di halaman **Master, Backup**.

## 8. Keterlacakan requirement

| PRD | Skenario di naskah ini | Tes E2E |
| --- | --- | --- |
| P-01 | 5.1 | `zz-production.spec.ts`: wizard pemasangan tertutup |
| P-02 | 5.1, 5.10 | `zz-production.spec.ts`: tanpa sesi semua halaman CSSD diarahkan ke login |
| P-03 | 5.1 | `zz-production.spec.ts`: admin membuat akun |
| P-04 | 5.1 | `zz-production.spec.ts`: admin menambah set |
| P-05 | 5.1, 5.5 | `zz-production.spec.ts`: admin mengatur kebijakan (positif); negatif hanya integrasi |
| P-06 | 5.2, 5.7 | `workflow.spec.ts`: petugas unit OK meminta set |
| P-07 | 5.3 | `workflow.spec.ts`: operator penerimaan menerima tray |
| P-08 | 5.4 | `workflow.spec.ts`: operator pengemasan menginspeksi per komponen |
| P-09 | 5.4 | `workflow.spec.ts`: operator pengemasan mencetak label |
| P-10 | 5.5, 5.6 | `workflow.spec.ts`: operator mesin, reviewer melepas; `zz-production.spec.ts`: reviewer menahan |
| P-11 | 5.7 | `x-uat-gaps.spec.ts`: paket dipindah rak |
| P-12 | 5.2, 5.7 | `workflow.spec.ts`: distribusi memenuhi permintaan, unit menerima dan mencatat penggunaan |
| P-13 | 5.8 | `workflow.spec.ts`: supervisor membuka dan menutup recall |
| P-14 | 5.8 | `workflow.spec.ts`: supervisor menelusuri |
| P-15 | 5.8 | `zz-production.spec.ts`: laporan menampilkan rasio, dasbor tren bulanan |
| P-16 | 5.8, 5.9 | `zz-production.spec.ts`: auditor membaca audit |
| P-17 | 5.1, 5.9, 5.10 | `zz-production.spec.ts`: admin membuat backup, endpoint kesehatan |
| P-18 | 5.3 | `x-uat-gaps.spec.ts`: pencatatan mundur penerimaan |

## 9. Hasil dan tanda tangan

UAT dinyatakan selesai oleh pemilik layanan, bukan oleh tim pengembang, setelah:

1. Semua skenario di bagian 5 dijalankan dan kolom hasil terisi.
2. Setiap skenario yang gagal punya catatan langkah dan pesan apa adanya, beserta pemilik perbaikan.
3. Uji restore backup ke server terpisah selesai dan dicatat.
4. Pelatihan petugas per peran selesai dan daftar hadir tersimpan.

| Peran penanda tangan | Nama | Paraf | Tanggal |
| --- | --- | --- | --- |
| Kepala CSSD | | | |
| Kepala PPI | | | |
| Pemilik layanan / manajemen | | | |
| TI rumah sakit | | | |
