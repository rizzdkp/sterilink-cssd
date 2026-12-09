# Serah terima ke tim dan tim agen

Dokumen ini untuk setiap anggota yang mulai bekerja di repo ini, baik sendiri maupun bersama agen AI. Aturan teknis untuk agen ada di [AGENTS.md](../AGENTS.md); aturan tim ada di [CONTRIBUTING.md](../CONTRIBUTING.md); lingkup produk di [CSSD-Master/PRD-MASTER.md](../CSSD-Master/PRD-MASTER.md).

## Mulai dalam empat langkah

Untuk setiap anggota, di laptopnya sendiri:

```bash
gh auth login
```

```bash
gh repo clone rizzdkp/sterilink-cssd
```

```bash
cd sterilink-cssd && pnpm install && pnpm siap
```

Langkah keempat: ambil issue, assign ke diri sendiri, lalu beri agen perintah di bagian "Memberi tugas ke agen" di bawah. Selesai. Sisanya (format, lint, tes, pesan commit, akun penulis) dicek otomatis oleh hook dan CI.

### Tugas awal per anggota

Setiap issue berisi kriteria selesai dan perintah siap salin untuk agen.

| Anggota      | Area | Issue                                                                                                                          |
| ------------ | ---- | ------------------------------------------------------------------------------------------------------------------------------ |
| @fikriplg    | E    | [#35 Uji migrasi di database berisi](https://github.com/rizzdkp/sterilink-cssd/issues/35)                                      |
| @androoo30   | B    | [#51 Lampiran bukti siklus: skema dan server (mulai setelah demo 11 Des)](https://github.com/rizzdkp/sterilink-cssd/issues/51) |
| @palapip16   | C    | [#52 Lampiran bukti siklus: layar (setelah #51 dan demo 11 Des)](https://github.com/rizzdkp/sterilink-cssd/issues/52)          |
| @Naufal0306  | A    | [#53 Uji restore backup otomatis](https://github.com/rizzdkp/sterilink-cssd/issues/53)                                         |
| @ShareMen216 | D    | [#54 Ekspor audit dengan rantai hash](https://github.com/rizzdkp/sterilink-cssd/issues/54)                                     |

Sudah selesai dan tertutup: #4 lewat PR #12, #5 lewat PR #25, #6 lewat PR #11, #7 lewat PR #20, #8 lewat PR #10, #13 lewat PR #17, #21 lewat PR #49, #22 lewat PR #24, #30 lewat PR #40, #31 lewat PR #48, #32 lewat PR #42, #33 lewat PR #43, #34 lewat PR #44, #36 lewat PR #38, #39 lewat PR #47, #45 lewat PR #50.

Tugas berikutnya diambil dari "Backlog siap diambil" di bawah: buat issue dulu, beri label area, lalu assign.

### Bila agen memakai token GitHub

Login dengan token sama sahnya dengan login lewat peramban, asalkan tokennya milik akun Anda sendiri:

1. Buat _fine-grained token_ di akun Anda sendiri (Settings, Developer settings), hanya untuk repo `rizzdkp/sterilink-cssd`, dengan izin Contents, Pull requests dan Issues: _Read and write_. Tanpa izin Administration.
2. Simpan token di berkas di luar folder repo, masuk dengan token itu, hapus berkasnya, lalu biarkan git memakai login yang sama:

   ```bash
   gh auth login --with-token < ~/token-github.txt
   ```

   ```bash
   gh auth setup-git
   ```

3. Jalankan `pnpm siap`. Identitas commit diambil dari akun pemilik token, jadi commit, PR dan issue agen tercatat atas username Anda.
4. Jangan menempel token ke chat agen, issue, PR, commit atau berkas di repo, dan jangan memakai token anggota lain. Bila token bocor, cabut di GitHub lalu buat yang baru.

## Posisi saat ini

- Produk v2.0: P-01 sampai P-18 selesai dan dibuktikan tes (PRD bagian 5). Tes: Vitest unit dan integrasi, Playwright E2E dengan axe.
- Gerbang go-live G1–G5 **belum** lulus dan bukan keputusan tim pengembang (PRD bagian 8).
- `main` dilindungi: PR wajib, 1 approval, 3 status check (pesan dan penulis commit; format, lint, tipe, tes; build dan E2E), branch harus mutakhir dengan `main` sebelum merge, riwayat linear, force push dan hapus branch diblokir. Aturan ini berlaku juga untuk admin (`enforce_admins`).
- Merge hanya lewat **Rebase and merge** (squash dan merge commit dimatikan), auto-merge aktif, tombol Update branch selalu muncul, branch dihapus otomatis setelah merge.

## Sebelum tim agen mulai

1. Selesai: PR serah terima (#3) sudah masuk `main`, berisi perbaikan audit dependensi, perbaikan CI, pemilik area, aturan agen, pagar izin dan dokumen ini.
2. Selesai: "Do not allow bypassing the above settings" (`enforce_admins`) menyala di aturan `main`, jadi token admin pun tidak bisa push langsung ke `main`. Agen yang berjalan di akun pemilik repo memakai token admin, sehingga PR pemilik repo juga butuh approval anggota lain.
3. Selesai: kelima anggota (androoo30, fikriplg, Naufal0306, palapip16, ShareMen216) sudah menerima undangan collaborator. Anggota baru menerima undangan di email atau di https://github.com/rizzdkp/sterilink-cssd/invitations sebelum menjalankan langkah "Mulai dalam empat langkah".
4. Setelah setiap pola di CODEOWNERS punya pemilik kedua, nyalakan juga "Require review from Code Owners". Jangan lebih dulu: selama suatu area hanya punya satu pemilik (saat ini B, C, D dan E), PR pemilik itu di areanya sendiri tidak bisa disetujui siapa pun karena penulis tidak boleh menyetujui PR sendiri. Area A dan berkas bawaan sudah dipegang berdua. Sampai saat itu CODEOWNERS tetap meminta review pemilik area secara otomatis.

## Supaya log tercatat per akun

GitHub mencatat commit atas akun yang emailnya cocok dengan email commit, dan mencatat PR, review, serta merge atas akun yang login di `gh`. Agen tidak punya akun sendiri; ia bekerja atas nama manusia yang menjalankannya. Karena itu:

1. **Setiap anggota menjalankan agennya di mesin dan login GitHub-nya sendiri.** Jangan berbagi satu akun atau satu token untuk beberapa orang, dan jangan menjalankan agen milik anggota A dengan login anggota B.
2. Di setiap clone, sekali saja, jalankan `pnpm siap` (lihat "Mulai dalam empat langkah"). Perintah ini mengambil username dan email noreply dari akun yang login di `gh`, jadi identitas commit tidak bisa salah ketik. Agen dilarang mengubah `user.name`, `user.email` dan `core.hooksPath` sendiri.
3. **Commit agen dibedakan dari commit tangan lewat trailer.** Biarkan trailer atribusi bawaan alat agen (misalnya `Co-Authored-By:` dari Claude Code) tetap di pesan commit. Di GitHub, commit tetap tercatat atas akun anggota, dan trailer menunjukkan bahwa agen ikut menulisnya. Kecualinya trailer yang emailnya tertaut ke akun GitHub orang di luar tim: GitHub akan mencatat orang itu sebagai kontributor repo. Contohnya `Co-Authored-By: RuFlo <ruv@ruv.net>` dari RuFlo/claude-flow yang tertaut ke akun ruvnet; matikan lewat `attribution.commit` di setelan Claude Code.
4. CI menolak PR yang berisi commit tanpa akun GitHub terkait, jadi kesalahan identitas ketahuan sebelum merge.
5. Rekap kontribusi per orang: GitHub, Insights, Contributors, atau `git shortlog -sne main`.

## Membagi kerja antar agen

- **Issue adalah kunci.** Sebelum agen mulai, manusia membuat atau memilih issue lalu meng-assign dirinya: `gh issue edit <n> --add-assignee @me`. Satu issue hanya dikerjakan satu agen.
- **Jangan dua agen di berkas yang sama.** Pakai tabel area di CONTRIBUTING.md. Tugas lintas area (misalnya skema plus layar) dipecah: skema dan `src/server` lebih dulu, layar menyusul di PR berikutnya.
- **Satu agen, satu branch, satu worktree.** Bila satu orang menjalankan beberapa agen sekaligus, setiap agen bekerja di `git worktree` sendiri agar tidak saling menimpa.
- **Review tetap tanggung jawab manusia.** Agen membuka PR; penulisnya (manusia) menyalakan auto-merge dengan metode Rebase; pemilik area membaca diff, menjalankan alur di layar bila menyentuh UI, lalu menyetujui; GitHub me-merge setelah CI hijau. Setiap anggota boleh memerintahkan agennya sendiri meng-approve PR anggota lain atau me-merge, setelah pemeriksaan di AGENTS.md bagian "Approve dan merge oleh agen" lulus. Boleh juga menunggu review agen pemilik repo (@rizzdkp) lebih dulu.

## Improvisasi: desain, penguatan alur, dan ide di luar issue

Boleh, dan memang diharapkan. Syaratnya sama dengan tugas lain, supaya perubahan tetap tercatat dan tidak saling menimpa:

1. **Buat issue dulu** (template "Permintaan fungsi"), beri label area, assign diri sendiri. Satu ide, satu issue, satu PR. Jangan menyelipkan improvisasi ke PR tugas lain.
2. **Di area orang lain**, tulis di issue dan tunggu tanggapan pemilik area sebelum agen mulai bila perubahannya besar. CODEOWNERS otomatis meminta review mereka di PR.
3. **Perubahan tampilan** tetap mengikuti [DESIGN.md](../DESIGN.md): token yang ada, ikon Phosphor, status berupa teks, target sentuh 44 px, lulus axe. Pemegang desain adalah @palapip16: perubahan tampilan yang besar atau yang mengubah arah desain dibahas dengannya di issue lebih dulu, dan DESIGN.md diperbarui di PR yang sama. Snapshot antrean diperbarui hanya bila perubahan memang disengaja, dan disebut di PR.
4. **Penguatan alur** di `src/server` tetap memakai pola mutasi di AGENTS.md (kapabilitas, transaksi, audit, `expectedVersion`) dan disertai tes. Gerbang pelepasan, recall dan kedaluwarsa hanya boleh diperketat, tidak dilonggarkan, kecuali ada keputusan tertulis dari rumah sakit yang dirujuk di PR.
5. **Di luar lingkup PRD** (fitur baru, integrasi luar, dependensi baru): tulis alasannya di issue dan PR. Dependensi baru butuh alasan di PR (AGENTS.md).

Pagar yang sama tetap menjaga semua improvisasi: CI (tes, E2E, axe, audit), review pemilik area, dan riwayat yang tidak bisa ditulis ulang. Perubahan yang belum meyakinkan tertahan di PR sampai CI hijau dan reviewer menyetujuinya, jadi review sungguhan tetap penting.

## Yang dijaga mesin, dan yang dijaga orang

| Pagar                                                          | Ditegakkan oleh                                | Bisa dilewati agen?                                                                                               |
| -------------------------------------------------------------- | ---------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| PR wajib, 1 approval, status check, tanpa force push ke `main` | Proteksi branch GitHub (server)                | Tidak; `enforce_admins` menyala                                                                                   |
| Pemilik area wajib menyetujui                                  | CODEOWNERS + "Require review from Code Owners" | Ya, sampai aturan itu dinyalakan (butir 4 di atas); sementara itu CODEOWNERS hanya meminta review                 |
| Format, lint, tipe, tes, build, E2E, audit                     | CI                                             | Tidak                                                                                                             |
| Pesan commit dan commit tertaut akun                           | Hook lokal + CI                                | Hook bisa dilewati di lokal, CI tidak                                                                             |
| Larangan push ke `main`, merge, ubah identitas, baca rahasia   | `.claude/settings.json` (izin Claude Code)     | Ini pagar lokal untuk Claude Code saja. Agen lain wajib mengikuti AGENTS.md; penegak akhirnya tetap baris di atas |
| Nilai klinis dari Master, gerbang G1–G5                        | Review manusia                                 | Ya. Inilah alasan review manusia tidak boleh dilewati                                                             |

## Backlog siap diambil

Diturunkan dari PRD bagian 6 dan 10. Buat issue per butir sebelum dikerjakan.

| Butir                                                          | Area     | Catatan                                                                                                                                                         |
| -------------------------------------------------------------- | -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Lampiran bukti siklus (cetakan mesin, foto BI) dengan checksum | B lalu C | Server di #51, layar di #52; ditunda sampai setelah demo 11 Desember 2026                                                                                       |
| Lampiran bukti ikut backup aplikasi                            | A        | Setelah #51: folder lampiran belum ikut `VACUUM INTO`, sementara wajib dicadangkan TI RS                                                                        |
| Notifikasi recall ke unit di luar aplikasi (WA, SMS, email)    | D        | Notifikasi di aplikasi sudah selesai lewat #33; kanal luar menunggu keputusan RS                                                                                |
| Observabilitas (metrik, alarm) dan uji restore terjadwal       | A        | Alarm backup basi lewat health check (#30); integritas backup (#10); uji restore otomatis di #53; uji restore nyata ke server cadangan tetap tugas TI RS (P-17) |
| SSO/IdP rumah sakit                                            | A        | Menunggu keputusan dan data IdP dari RS                                                                                                                         |
| Migrasi PostgreSQL                                             | B        | Hanya bila RS memakai lebih dari satu server atau volume besar                                                                                                  |
| Adapter printer label, impor mesin, RME/SATUSEHAT              | A, B     | Terblokir: menunggu spesifikasi vendor dan kontrak                                                                                                              |

Pekerjaan non-kode yang tetap milik manusia: uji beban sebelum go-live, uji pembaca layar manual, UAT per peran, dan seluruh gerbang G1–G5.

## Memberi tugas ke agen

Contoh perintah awal yang cukup untuk agen di repo ini:

```text
Kerjakan issue #<n>. Baca AGENTS.md dan docs/HANDOFF.md dulu.
Buat branch dari origin/main, tulis tes lebih dulu, jalankan pnpm check
(dan pnpm build + pnpm test:e2e bila menyentuh layar), lalu buka PR yang
menautkan issue. Setelah PR dibuka, nyalakan auto-merge dengan
gh pr merge <nomor PR> --auto --rebase. Laporkan hasil perintah apa adanya.
```
