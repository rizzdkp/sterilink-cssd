# SIMRS CSSD

[![CI](https://github.com/rizzdkp/sterilink-cssd/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/rizzdkp/sterilink-cssd/actions/workflows/ci.yml)
![Next.js 16](https://img.shields.io/badge/Next.js-16-000000?logo=nextdotjs&logoColor=white)
![React 19](https://img.shields.io/badge/React-19-149eca?logo=react&logoColor=white)
![TypeScript 5.9](https://img.shields.io/badge/TypeScript-5.9-3178c6?logo=typescript&logoColor=white)
![Prisma 7](https://img.shields.io/badge/Prisma-7-2d3748?logo=prisma&logoColor=white)
![SQLite](https://img.shields.io/badge/SQLite-WAL-003b57?logo=sqlite&logoColor=white)
![Node.js 22](https://img.shields.io/badge/Node.js-%E2%89%A522.13-5fa04e?logo=nodedotjs&logoColor=white)
![pnpm 9](https://img.shields.io/badge/pnpm-9-f69220?logo=pnpm&logoColor=white)
![Vitest](https://img.shields.io/badge/tes-Vitest-6e9f18?logo=vitest&logoColor=white)
![Playwright](https://img.shields.io/badge/E2E-Playwright-2ead33?logo=playwright&logoColor=white)
![WCAG 2.2 AA](https://img.shields.io/badge/aksesibilitas-WCAG%202.2%20AA-1f6feb)
![Go-live](https://img.shields.io/badge/go--live-menunggu%20G1%E2%80%93G5%20RS-b45309)

Modul Instalasi Sterilisasi Sentral untuk SIMRS: permintaan unit, penerimaan tray, dekontaminasi, inspeksi per komponen, pengemasan dan label, siklus mesin, keputusan mutu, stok steril dengan kedaluwarsa, distribusi, penggunaan, recall dan CAPA, laporan, audit, dan backup.

| Butuh                                          | Baca                                                               |
| ---------------------------------------------- | ------------------------------------------------------------------ |
| Lingkup dan status per requirement (v2.0)      | [CSSD-Master/PRD-MASTER.md](CSSD-Master/PRD-MASTER.md)             |
| Naskah UAT per peran untuk gerbang G5          | [CSSD-Master/05-UAT-PER-PERAN.md](CSSD-Master/05-UAT-PER-PERAN.md) |
| Mulai bekerja di repo ini (empat langkah)      | [docs/HANDOFF.md](docs/HANDOFF.md)                                 |
| Alur kerja tim, pesan commit, pembagian area   | [CONTRIBUTING.md](CONTRIBUTING.md)                                 |
| Aturan untuk agen AI (Claude Code, Codex, ...) | [AGENTS.md](AGENTS.md)                                             |
| Tampilan dan token desain                      | [DESIGN.md](DESIGN.md)                                             |

## Tim

Setiap anggota memegang satu area dan menjadi reviewer utamanya (area A dipegang berdua); GitHub otomatis meminta review pemilik area lewat [CODEOWNERS](.github/CODEOWNERS).

| Anggota                                                                                                                   | Area                     | Lingkup                                             | Log kerja                                                                                                                                                             |
| ------------------------------------------------------------------------------------------------------------------------- | ------------------------ | --------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| <img src="https://github.com/rizzdkp.png?size=40" width="20" alt="" /> [@rizzdkp](https://github.com/rizzdkp)             | A. Platform dan keamanan | Login, peran, akun, backup, proxy, CI               | [commit](https://github.com/rizzdkp/sterilink-cssd/commits?author=rizzdkp) · [PR](https://github.com/rizzdkp/sterilink-cssd/pulls?q=is%3Apr+author%3Arizzdkp)         |
| <img src="https://github.com/Naufal0306.png?size=40" width="20" alt="" /> [@Naufal0306](https://github.com/Naufal0306)    | A. Platform dan keamanan | Login, peran, akun, backup, proxy, CI               | [commit](https://github.com/rizzdkp/sterilink-cssd/commits?author=Naufal0306) · [PR](https://github.com/rizzdkp/sterilink-cssd/pulls?q=is%3Apr+author%3ANaufal0306)   |
| <img src="https://github.com/androoo30.png?size=40" width="20" alt="" /> [@androoo30](https://github.com/androoo30)       | B. Data dan alur domain  | Skema Prisma, alur kerja, Master, antrean           | [commit](https://github.com/rizzdkp/sterilink-cssd/commits?author=androoo30) · [PR](https://github.com/rizzdkp/sterilink-cssd/pulls?q=is%3Apr+author%3Aandrooo30)     |
| <img src="https://github.com/palapip16.png?size=40" width="20" alt="" /> [@palapip16](https://github.com/palapip16)       | C. Layar dan desain      | Desain, layar operasional, komponen, CSS, DESIGN.md | [commit](https://github.com/rizzdkp/sterilink-cssd/commits?author=palapip16) · [PR](https://github.com/rizzdkp/sterilink-cssd/pulls?q=is%3Apr+author%3Apalapip16)     |
| <img src="https://github.com/ShareMen216.png?size=40" width="20" alt="" /> [@ShareMen216](https://github.com/ShareMen216) | D. Supervisi dan admin   | Admin, laporan, audit, telusur, recall              | [commit](https://github.com/rizzdkp/sterilink-cssd/commits?author=ShareMen216) · [PR](https://github.com/rizzdkp/sterilink-cssd/pulls?q=is%3Apr+author%3AShareMen216) |
| <img src="https://github.com/fikriplg.png?size=40" width="20" alt="" /> [@fikriplg](https://github.com/fikriplg)          | E. Mutu, tes dan dokumen | Tes, PRD, README                                    | [commit](https://github.com/rizzdkp/sterilink-cssd/commits?author=fikriplg) · [PR](https://github.com/rizzdkp/sterilink-cssd/pulls?q=is%3Apr+author%3Afikriplg)       |

Setiap commit, PR, review dan merge tercatat atas akun GitHub orang yang mengerjakannya, termasuk pekerjaan yang ditulis bersama agen AI (ditandai trailer `Co-Authored-By`). `pnpm siap` menyetel identitas commit dari akun yang login di `gh`, dan CI menolak commit yang tidak tertaut ke akun GitHub. Rekap seluruh tim: [Contributors](https://github.com/rizzdkp/sterilink-cssd/graphs/contributors) · [Pulse](https://github.com/rizzdkp/sterilink-cssd/pulse) · [semua commit](https://github.com/rizzdkp/sterilink-cssd/commits/main).

## Pemasangan di rumah sakit

Satu server (Windows atau Linux) dengan Node.js 22.13 atau lebih baru dan pnpm 9. Tidak perlu server database terpisah: data tersimpan di satu berkas SQLite.

```bash
pnpm install --frozen-lockfile
```

```bash
pnpm db:setup
```

```bash
pnpm build
```

```bash
pnpm start
```

Buka alamat server di peramban. Database baru kosong, jadi aplikasi membuka **wizard pemasangan**: isi nama dan kode rumah sakit, zona waktu (WIB/WITA/WIT), dan akun admin pertama. Wizard tertutup permanen setelah itu.

Setelah masuk sebagai admin, halaman **Master** menampilkan daftar kesiapan operasional. Isi berurutan:

1. **Unit, rak, mesin**: unit pengguna (OK, VK, poli), rak penyimpanan steril, mesin sterilisasi beserta metodenya.
2. **Fasilitas dan kebijakan**: indikator wajib (fisik, kimia, biologis) per metode, dengan rujukan SOP/IFU rumah sakit. Tanpa kebijakan, siklus metode itu tidak bisa diselesaikan.
3. **Set dan tray**: setiap set dengan daftar komponen dan jumlahnya, masa simpan steril (hari), lalu tray fisik sesuai label yang terpasang.
4. **Pengguna**: satu akun per petugas dengan perannya. Kata sandi awal diberikan langsung dan wajib diganti saat masuk pertama.

Daftar kesiapan berubah menjadi "Siap dipakai operasional" bila semuanya terisi.

## Peran

| Peran               | Pekerjaan                                                                                    |
| ------------------- | -------------------------------------------------------------------------------------------- |
| Petugas Unit        | Meminta set untuk unitnya, menerima atau menolak paket, mencatat penggunaan                  |
| Operator Penerimaan | Menerima tray kotor, mencatat dekontaminasi                                                  |
| Operator Pengemasan | Inspeksi per komponen, membuat paket, mencetak label Code 128                                |
| Operator Mesin      | Menyusun muatan, menjalankan siklus, mencatat bukti                                          |
| Reviewer Mutu       | Mencatat bukti, melepas, menahan, menolak (tidak untuk batch yang ia jalankan sendiri)       |
| Petugas Distribusi  | Memenuhi permintaan, mengirim paket, menempatkan dan memindah rak, menarik paket kedaluwarsa |
| Supervisor CSSD     | Recall dan CAPA, laporan, audit                                                              |
| Auditor             | Membaca semua, laporan, audit, ekspor                                                        |
| Admin CSSD          | Master, kebijakan, akun, backup. Tidak memproses atau melepas paket.                         |

## Konfigurasi

Semua opsional. Isi lewat variabel lingkungan layanan.

| Variabel                     | Bawaan                 | Keterangan                                                                                                 |
| ---------------------------- | ---------------------- | ---------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`               | `file:./prisma/dev.db` | Lokasi berkas database. Letakkan di disk yang dicadangkan.                                                 |
| `BETTER_AUTH_URL`            | dari permintaan        | Alamat publik aplikasi, misalnya `https://cssd.rs.go.id`. Isi bila memakai HTTPS di balik proxy.           |
| `BETTER_AUTH_SECRET`         | dibuat otomatis        | Rahasia sesi (minimal 32 karakter). Bila kosong, dibuat acak sekali dan disimpan di `prisma/.auth-secret`. |
| `CSSD_TRUSTED_ORIGINS`       | kosong                 | Alamat tambahan yang boleh mengirim formulir login, dipisah koma.                                          |
| `CSSD_BACKUP_DIR`            | `backups`              | Folder backup otomatis.                                                                                    |
| `CSSD_BACKUP_RETENTION_DAYS` | `14`                   | Lama backup disimpan.                                                                                      |
| `CSSD_LOGIN_RATE_MAX`        | `10`                   | Percobaan masuk per 15 menit per alamat.                                                                   |

## Backup dan pemulihan

- Backup harian dibuat otomatis oleh aplikasi (`VACUUM INTO`, aman saat aplikasi berjalan) dan disimpan 14 hari.
- Setiap backup harian otomatis langsung menjalani uji restore pada salinan sementara di luar folder backup (`restoreTestBackup`): memeriksa keberadaan migrasi terakhir, keterbacaan tabel inti (`Facility`, `User`), serta keutuhan rantai hash audit tanpa menyentuh berkas backup asli maupun database aktif.
- Admin bisa membuat dan mengunduh backup kapan saja dari **Master, Backup**. Setiap unduhan tercatat di audit.
- Untuk jadwal dari luar aplikasi (Task Scheduler atau cron): `pnpm backup`.
- Untuk menjalankan uji restore secara manual oleh TI: `pnpm backup:restore-test` (atau `pnpm backup:restore-test <nama-berkas.db>`).
- Endpoint `GET /api/health` memantau umur backup terverifikasi (`backupAgeHours`) dan umur uji restore terakhir yang lulus (`restoreTestAgeHours`), serta membalas `503` (`degraded`) bila uji restore gagal atau lebih tua dari 26 jam.
- Langkah pemulihan tertulis di halaman Backup. Uji restore otomatis hanya memeriksa kelayakan berkas salinan; uji pemulihan nyata ke server cadangan sebelum go-live dan secara berkala tetap menjadi tugas TI rumah sakit (P-17).

## Keamanan

- Kata sandi di-hash (scrypt) oleh Better Auth; sesi 12 jam di database, cookie httpOnly dan sameSite.
- Masuk dibatasi 10 percobaan per 15 menit; pesan salah sandi tidak membedakan username yang ada.
- Akun nonaktif tidak bisa masuk; perubahan peran atau penonaktifan mencabut sesi seketika.
- Setiap aksi diperiksa kapabilitas peran dan lingkup fasilitas/unit di server, dalam transaksi, dan tercatat di audit atas nama orangnya.
- Ekspor CSV dinetralkan dari formula injection dan tercatat di audit.
- `pnpm audit --prod`: tidak ada kerentanan yang diketahui pada dependensi produksi saat rilis ini, tanpa pengecualian. Dua paket turunan Prisma dipaksa ke versi perbaikan lewat `pnpm.overrides` di `package.json`: `cross-spawn` ≥ 7.1.2 (GHSA-ghv9-86vm-4v8m, GHSA-m6qr-m48x-3xhh) dan `effect` ≥ 3.22.6 (GHSA-7589-6fvf-x4pw). Hapus override itu begitu Prisma sendiri memakai versi tersebut.

## Pencatatan saat sistem mati

Penerimaan tray dan hasil indikator bisa dicatat dengan waktu kejadian sebenarnya (paling jauh 72 jam ke belakang) beserta alasannya. Waktu pencatatan server tetap tersimpan terpisah.

## Data latihan

Untuk pelatihan petugas atau server staging, muat data latihan ke database **kosong**:

```bash
CSSD_TRAINING_PASSWORD="<sandi latihan pilihan Anda>" pnpm db:seed:training
```

Isinya 12 batch contoh, set, mesin, rak, tray, dan satu akun per peran (`latihan.admin`, `latihan.penerimaan`, `latihan.unit.ok`, dan seterusnya) dengan kata sandi dari variabel tersebut. Semua batch latihan berlabel "Data latihan". Perintah ini menolak berjalan di production atau pada database yang sudah dipasang.

## Pengembangan dan pengujian

| Perintah                          | Fungsi                                                                                                                                                                                                     |
| --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm dev`                        | Server pengembangan                                                                                                                                                                                        |
| `pnpm check`                      | Format, lint, typecheck dan tes sekaligus (sama dengan CI)                                                                                                                                                 |
| `pnpm typecheck`                  | Pemeriksaan tipe                                                                                                                                                                                           |
| `pnpm test`                       | 109 tes unit dan integrasi pada SQLite nyata                                                                                                                                                               |
| `pnpm build` lalu `pnpm test:e2e` | 35 tes Playwright terhadap build produksi: alur lengkap lintas peran, login, akun, master, laporan, audit, backup, pencatatan mundur, pindah rak, aksesibilitas axe WCAG 2.2 AA, reflow 1440/1280/1024/390 |

## Batas yang tetap membutuhkan rumah sakit

Aplikasi bisa dipakai penuh tanpa hal berikut; data dicatat petugas secara manual. Integrasi ini butuh kontrak dengan pihak luar sehingga tidak dibuat tiruan:

- Login lewat SSO/IdP rumah sakit (saat ini akun lokal per petugas).
- Integrasi SIMRS/RME untuk referensi tindakan pasien, CMMS, impor otomatis dari mesin, SATUSEHAT.

Sebelum go-live, pemilik layanan tetap menandatangani: SOP/IFU yang dimasukkan ke kebijakan, UAT per peran, uji pemulihan backup, dan pelatihan petugas (PRD-MASTER bagian 8).
