<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# Aturan proyek untuk agen

Berlaku untuk setiap agen AI (Claude Code, Codex, Cursor, dan lainnya) yang bekerja di repo ini. Aturan manusia ada di [CONTRIBUTING.md](CONTRIBUTING.md); aturan di bawah ini menambahkannya, bukan menggantikan. Lingkup produk ada di [CSSD-Master/PRD-MASTER.md](CSSD-Master/PRD-MASTER.md), status kerja dan backlog di [docs/HANDOFF.md](docs/HANDOFF.md).

Aplikasi ini dipakai rumah sakit untuk alat yang masuk ke tubuh pasien. Kesalahan di gerbang pelepasan, recall atau kedaluwarsa berarti alat tidak steril sampai ke kamar operasi. Ragu berarti berhenti dan bertanya ke manusia yang memberi tugas.

## Stack

Next.js 16 App Router (Server Actions, `src/proxy.ts`), React 19, TypeScript, Prisma 7 + SQLite (better-sqlite3, WAL), Better Auth, Vitest, Playwright. Node 22, pnpm. Tidak ada layanan lain; jangan menambah dependensi tanpa alasan di PR.

## Batas yang tidak boleh dilanggar

1. **Jangan push ke `main`, jangan merge PR, jangan menyetujui PR.** Agen membuka PR dari branch sendiri; manusia yang meninjau dan me-merge. Jangan pakai `gh pr merge` (termasuk `--auto`), `--admin`, atau cara lain melewati proteksi branch. Auto-merge dinyalakan oleh manusia penulis PR.
2. **Jangan menulis ulang riwayat yang sudah di-push**: tanpa `git push --force`, `git rebase` atas commit orang lain, `git reset --hard` ke commit remote orang lain, atau `filter-branch`.
3. **Jangan melemahkan pagar**: `.github/workflows/`, `.github/CODEOWNERS`, `.githooks/`, `scripts/check-commit-msg.mjs`, `scripts/install-hooks.mjs`, `eslint.config.mjs`, `.claude/settings.json`, `pnpm.auditConfig` di `package.json`, dan pengaturan repo GitHub hanya diubah bila tugasnya memang itu, dalam PR tersendiri yang menyebut alasannya. Jangan menambah `eslint-disable`, `@ts-ignore`, `test.skip` atau `--no-verify` untuk membuat pemeriksaan hijau.
4. **Jangan membaca, menampilkan atau meng-commit rahasia**: `.env*`, `prisma/.auth-secret`, `prisma/training-credentials.txt`, `*.db`, `backups/`. Jangan menempel token atau sandi ke chat, issue, PR atau log.
5. **Identitas commit milik manusia yang menjalankan agen.** Commit memakai `git config user.name/user.email` anggota itu (email noreply GitHub). Jangan mengubah konfigurasi identitas, jangan commit atas nama anggota lain, jangan memalsukan tanggal.
6. **Tidak ada nilai klinis atau data contoh di jalur produksi.** Masa simpan, indikator wajib, isi set, unit dan mesin datang dari Master yang diisi rumah sakit. Bila belum dikonfigurasi, tolak dengan pesan yang menyebut apa yang harus diisi. Data latihan hanya lewat `pnpm db:seed:training`.
7. **Gerbang go-live G1–G5 (PRD bagian 8) milik rumah sakit.** Jangan menandainya lulus dan jangan menulis bahwa aplikasi "siap go-live" hanya karena tes lulus.
8. **Jangan menjalankan perintah yang menghapus data lokal anggota** (`prisma migrate reset`, menghapus `prisma/*.db` atau `backups/`) tanpa persetujuan eksplisit di chat.

## Alur kerja agen

1. Satu tugas = satu issue = satu branch `<tipe>/<ringkas>` dari `origin/main` terbaru = satu PR. Jangan mencampur perubahan yang tidak diminta.
2. Baca kode yang akan diubah dan tes di sekitarnya sebelum menulis. Untuk API Next.js, baca `node_modules/next/dist/docs/` (lihat blok di atas).
3. Perubahan perilaku disertai tes. Bug: tulis tes yang gagal dulu, lalu perbaiki.
4. Sebelum membuka PR, jalankan dan pastikan lulus:

   ```bash
   pnpm check
   ```

   Bila menyentuh layar, alur atau `src/server`, jalankan juga `pnpm build` lalu `pnpm test:e2e`. Laporkan hasil apa adanya di badan PR; jangan menulis "lulus" untuk perintah yang tidak dijalankan.

5. Pesan commit mengikuti Conventional Commits dalam bahasa Indonesia, misalnya `fix(stok): paket kedaluwarsa tidak bisa dikirim`. Hook lokal dan CI menolak format lain.
6. Isi template PR, tautkan issue (`Closes #n`), sebut area yang tersentuh. CODEOWNERS otomatis meminta review pemilik area.
7. Bila CI merah, perbaiki di branch yang sama dengan commit baru. Bila penyebabnya di luar lingkup tugas, berhenti dan laporkan.

## Pola kode yang wajib diikuti

- **Aturan bisnis hanya di `src/server`.** Halaman dan komponen di `src/app` dan `src/components` memanggil Server Action (`src/server/actions.ts`, `admin-actions.ts`) atau fungsi query (`pages.ts`, `admin-data.ts`); mereka tidak menyentuh Prisma langsung.
- **Setiap mutasi** mengikuti pola `recordCleaning` di `src/server/workflow.ts`: `requireCapability(actor, '<kapabilitas>')` lebih dulu, seluruh penulisan di dalam `prisma.$transaction`, `audit(tx, ...)` di transaksi yang sama, dan cek `expectedVersion` lalu `version: { increment: 1 }` untuk entitas yang bisa diubah bersamaan.
- **Galat domain** memakai `DomainError` dengan kode `CSSD_*` dan pesan berbahasa Indonesia yang bisa ditindaklanjuti petugas. Jangan membocorkan detail teknis ke pengguna.
- **Audit append-only**: jangan menambah jalur yang mengubah atau menghapus baris audit.
- **Waktu** disimpan UTC, ditampilkan dalam zona fasilitas (`src/server/time.ts`). Tidak ada identitas pasien di label, log atau antrean.
- **Tampilan** mengikuti [DESIGN.md](DESIGN.md): token yang ada, ikon Phosphor, status berupa teks (bukan warna saja), target sentuh 44 px. Perubahan visual pada antrean bisa menggeser snapshot `tests/e2e/queue.spec.ts-snapshots`; perbarui snapshot hanya bila perubahan tampilan memang disengaja, dan sebutkan di PR.
- **Skema**: ubah `prisma/schema.prisma` lalu `pnpm exec prisma migrate dev --name <nama>`. Jangan mengedit migrasi yang sudah ada di `main`.
- **Bahasa**: teks antarmuka, pesan galat, komentar dan commit dalam bahasa Indonesia; nama variabel dan fungsi dalam bahasa Inggris.

## Peta cepat

| Butuh                                                                | Lihat                                                             |
| -------------------------------------------------------------------- | ----------------------------------------------------------------- |
| Alur domain (penerimaan, inspeksi, batch, rilis, distribusi, recall) | `src/server/workflow.ts`                                          |
| Antrean kerja                                                        | `src/server/queue/`                                               |
| Peran dan kapabilitas                                                | `src/server/identity.ts`                                          |
| Login, sesi, akun                                                    | `src/server/auth.ts`, `accounts.ts`                               |
| Master dan kebijakan bukti                                           | `src/server/master.ts`                                            |
| Laporan dan ekspor                                                   | `src/server/reports.ts`                                           |
| Tes domain                                                           | `tests/integration/*.test.ts` (database SQLite sementara per run) |
| Tes layar                                                            | `tests/e2e/*.spec.ts`                                             |
