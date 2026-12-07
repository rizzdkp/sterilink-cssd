# Cara kerja tim

Proyek ini dikerjakan enam orang. Aturan di sini menjaga dua hal: kode tetap konsisten walau ditulis banyak tangan, dan setiap perubahan tercatat atas username GitHub orang yang mengerjakannya.

Lingkup produk dan status requirement ada di [CSSD-Master/PRD-MASTER.md](CSSD-Master/PRD-MASTER.md). Bila ragu apakah sebuah perubahan termasuk lingkup, cek di sana dulu.

Bekerja bersama agen AI? Baca juga [AGENTS.md](AGENTS.md) untuk aturan agen dan [docs/HANDOFF.md](docs/HANDOFF.md) untuk setup per akun, pembagian kerja antar agen, dan backlog.

## Persiapan sekali per anggota

1. Pasang Node.js 22 (lihat `.nvmrc`), pnpm 9, Git, dan [GitHub CLI](https://cli.github.com/).
2. Masuk ke GitHub dari terminal, lalu clone:

   ```bash
   gh auth login
   ```

   ```bash
   gh repo clone <pemilik>/sterilink-cssd
   ```

3. Pasang dependensi lalu siapkan clone ini:

   ```bash
   pnpm install
   ```

   ```bash
   pnpm siap
   ```

   `pnpm siap` menyetel identitas commit dari akun yang login di `gh` (username dan email noreply), sehingga log tercatat atas username Anda; lalu mengaktifkan hook git dan menyiapkan database lokal. Commit dengan email yang tidak terhubung ke akun GitHub akan **ditolak CI**. Cek tanpa mengubah apa pun: `pnpm siap --cek`.

4. Muat data latihan bila butuh akun per peran untuk mencoba layar (lihat README bagian Data latihan), lalu `pnpm dev`.

## Alur kerja

```
issue  ->  branch dari main  ->  commit kecil  ->  pull request + auto-merge  ->  CI hijau + 1 review  ->  GitHub me-merge
```

1. Ambil atau buat issue. Satu issue, satu tujuan.
2. Buat branch dari `main` terbaru dengan nama `<tipe>/<ringkas>`, misalnya `feat/reservasi-paket` atau `fix/label-cetak-ulang`.
3. Commit kecil dan sering, masing-masing dengan pesan yang menjelaskan satu perubahan.
4. Sebelum membuka PR, jalankan `pnpm check`. Bila mengubah layar atau alur, jalankan juga `pnpm build` lalu `pnpm test:e2e`.
5. Buka PR ke `main`, isi template, minta review dari pemilik area (tabel di bawah).
6. Penulis PR menekan **Enable auto-merge** dengan metode **Rebase and merge**, atau menjalankan `gh pr merge <n> --auto --rebase`. GitHub me-merge sendiri begitu CI hijau dan satu anggota lain menyetujui. Bila `main` sudah bergerak, PR wajib diuji ulang terhadap `main` terbaru: penulis PR menekan **Update branch** di PR-nya sendiri, lalu auto-merge berjalan setelah CI ulang hijau. Aturan ini mencegah dua PR yang masing-masing hijau merusak `main` saat digabung. Selalu pilih Rebase, jangan Squash atau Merge commit, agar setiap commit tetap tercatat atas penulisnya.

Larangan:

- Push langsung ke `main` (branch dilindungi).
- `git push --force` ke branch milik orang lain, atau menulis ulang commit orang lain.
- Commit atas nama orang lain, atau menggabungkan pekerjaan beberapa orang dalam satu commit tanpa `Co-authored-by`.

Bila mengerjakan bersama dalam satu commit, tambahkan baris di akhir pesan agar kedua orang tercatat:

```
Co-authored-by: Nama Rekan <12345678+username@users.noreply.github.com>
```

## Pesan commit

Format [Conventional Commits](https://www.conventionalcommits.org/), diperiksa hook lokal dan CI:

```
<tipe>(<area opsional>): <ringkasan dalam bahasa Indonesia, maks 100 karakter>
```

| Tipe                   | Dipakai untuk                          |
| ---------------------- | -------------------------------------- |
| `feat`                 | Fungsi baru untuk pengguna             |
| `fix`                  | Perbaikan bug                          |
| `test`                 | Menambah atau memperbaiki tes          |
| `docs`                 | Dokumen saja                           |
| `refactor`             | Merapikan kode tanpa mengubah perilaku |
| `style`                | Tampilan atau format, tanpa logika     |
| `perf`                 | Kinerja                                |
| `build`, `ci`, `chore` | Dependensi, pipeline, pemeliharaan     |

Contoh: `feat(stok): tarik paket kedaluwarsa dari rak`, `fix(label): cetak ulang tidak menambah paket`.

## Pembagian area

Setiap area punya pemilik yang menjadi reviewer utama; area A dipegang dua orang. Semua anggota boleh mengubah area mana pun, tetapi PR yang menyentuh suatu area perlu disetujui pemiliknya.

| Area                     | Lingkup kode                                                                                                               | Pemilik                        |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------- | ------------------------------ |
| A. Platform dan keamanan | `src/server/auth.ts`, `identity.ts`, `accounts.ts`, `backup.ts`, `src/proxy.ts`, `.github/`                                | @rizzdkp, @Naufal0306 (Naufal) |
| B. Data dan alur domain  | `prisma/`, `src/server/workflow.ts`, `master.ts`, `src/server/queue/`                                                      | @androoo30 (Leandro)           |
| C. Layar dan desain      | `src/app/cssd/` antrean, penerimaan, batch, stok, distribusi, permintaan; login, akun, `src/components/`, CSS, `DESIGN.md` | @palapip16 (Nouval)            |
| D. Supervisi dan admin   | `src/app/cssd/admin`, `reports`, `audit`, `trace`, `recalls`, `src/server/reports.ts`                                      | @ShareMen216 (Faiz)            |
| E. Mutu, tes dan dokumen | `tests/`, `CSSD-Master/`, `README.md`                                                                                      | @fikriplg (Fikri)              |

Pemilik dicerminkan di `.github/CODEOWNERS`, sehingga GitHub otomatis meminta review pemilik area yang tersentuh PR. Pembagian bisa diubah lewat PR yang memperbarui tabel ini dan CODEOWNERS sekaligus.

## Aturan kode

Supaya hasilnya terasa ditulis satu orang:

- **Format dan lint tidak diperdebatkan.** Prettier dan ESLint yang memutuskan. Jalankan `pnpm format` dan `pnpm lint:fix`; jangan menonaktifkan aturan tanpa alasan tertulis di PR.
- **Aturan bisnis hanya di `src/server`.** Halaman dan komponen memanggil Server Action atau fungsi query; mereka tidak menulis ke database langsung.
- **Setiap mutasi:** periksa kapabilitas dengan `requireCapability`, jalankan di dalam `prisma.$transaction`, tulis `audit()` di transaksi yang sama, dan pakai `expectedVersion` untuk entitas yang bisa diubah bersamaan.
- **Tidak ada nilai klinis di kode.** Masa simpan, indikator wajib, isi set, unit dan mesin datang dari Master. Bila belum dikonfigurasi, tolak dengan pesan yang menyebut apa yang harus diisi.
- **Tidak ada data contoh di jalur produksi.** Data latihan hanya lewat `pnpm db:seed:training`.
- **Setiap perubahan perilaku disertai tes.** Aturan domain di `tests/integration`, alur layar di `tests/e2e`. Bug diperbaiki dengan tes yang gagal dulu.
- **Tampilan mengikuti [DESIGN.md](DESIGN.md)** (pemegang desain: @palapip16): token warna dan jarak yang ada, ikon Phosphor, label status berupa teks (bukan warna saja), target sentuh 44 px.
- **Bahasa:** teks antarmuka, pesan galat, komentar dan pesan commit dalam bahasa Indonesia. Nama variabel dan fungsi dalam bahasa Inggris.
- **Jangan commit** database (`*.db`), rahasia (`.env*`, `prisma/.auth-secret`), kredensial latihan, atau folder `backups/`. Semuanya sudah ada di `.gitignore`.

## Perintah

| Perintah                                     | Fungsi                                                             |
| -------------------------------------------- | ------------------------------------------------------------------ |
| `pnpm siap`                                  | Menyetel identitas commit dari akun `gh`, hook git, database lokal |
| `pnpm dev`                                   | Server pengembangan                                                |
| `pnpm check`                                 | Format, lint, typecheck, tes unit dan integrasi (sama dengan CI)   |
| `pnpm format` / `pnpm lint:fix`              | Merapikan otomatis                                                 |
| `pnpm build` lalu `pnpm test:e2e`            | Build produksi dan tes Playwright                                  |
| `pnpm exec prisma migrate dev --name <nama>` | Membuat migrasi setelah mengubah `prisma/schema.prisma`            |

## Melihat kontribusi

Riwayat per orang bisa dilihat di GitHub, Insights, Contributors, atau dari terminal:

```bash
git shortlog -sne main
```
