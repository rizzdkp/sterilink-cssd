# Verifikasi Rantai Hash Ekspor CSV Audit

Dokumen ini menjelaskan cara memverifikasi integritas berkas ekspor CSV audit (`kind=audit`) di luar aplikasi, tanpa perlu mengakses database atau kode server.

## 1. Struktur kolom CSV

Berkas CSV diawali UTF-8 BOM (`\uFEFF`), dipisahkan koma (`,`), dengan akhir baris CRLF (`\r\n`). Enam kolom pertama dipertahankan seperti format lama, diikuti delapan kolom rantai hash:

| Kolom CSV       | Keterangan                                                             | Pemetaan ke input hash (`computeAuditHash`) |
| --------------- | ---------------------------------------------------------------------- | ------------------------------------------- |
| `waktu_utc`     | Waktu kejadian dalam ISO 8601 UTC (`YYYY-MM-DDTHH:mm:ss.sssZ`)         | `occurredAt` (string ISO UTC)               |
| `kejadian`      | Nama aksi yang tercatat                                                | `action`                                    |
| `kode`          | Kode entitas (`BT-...`, `PK-...`, `audit`, dll.)                       | `entityCode`                                |
| `pelaku`        | Nama petugas pelaku                                                    | `actorName`                                 |
| `peran`         | Label peran pelaku saat kejadian                                       | `actorRole`                                 |
| `keterangan`    | Rincian kejadian (kosong berarti `null`)                               | `detail` (`null` bila kosong)               |
| `status_rantai` | `berantai` untuk baris ber-hash, atau `sebelum rantai` untuk data lama | Tidak ikut di-hash                          |
| `seq`           | Nomor urut rantai per fasilitas (bilangan bulat, mulai dari `1`)       | `seq` (angka `number`)                      |
| `prev_hash`     | Hash baris sebelumnya (64 karakter hex; `seq = 1` berisi 64 angka `0`) | `prevHash`                                  |
| `hash`          | SHA-256 hex (64 karakter huruf kecil) hasil perhitungan baris ini      | Nilai yang dibandingkan                     |
| `facility_id`   | ID fasilitas                                                           | `facilityId`                                |
| `actor_id`      | ID akun pelaku                                                         | `actorId`                                   |
| `entity_type`   | Jenis entitas (`LOAD`, `PACKAGE`, `EXPORT`, dll.)                      | `entityType`                                |
| `related`       | Daftar kode terkait yang diapit spasi, misalnya `" BT-0021 PK-0001 "`  | `related` (jangan di-trim)                  |

> **Catatan:** Ekspor tidak memuat identitas pasien. Urutan baris menempatkan baris `sebelum rantai` lebih dulu (kronologis), lalu baris `berantai` berurutan menurut `seq` menaik.

## 2. Pra-pemrosesan sel CSV sebelum verifikasi

1. **Parsing CSV standar (RFC 4180):** buang UTF-8 BOM di awal berkas, buka tanda kutip ganda (`"..."`) dan ubah `""` menjadi `"`. **Jangan** memotong (_trim_) spasi awal atau akhir sel, karena kolom `related` memang diapit spasi.
2. **Penetralan formula injection (`csvCell`):** demi keamanan saat berkas dibuka di Excel/spreadsheet, setiap sel yang diawali karakter `=`, `+`, `-`, `@`, tab (`\t`), atau carriage return (`\r`) diberi satu tanda kutip tunggal (`'`) di depannya. Sebelum menghitung ulang hash, buang satu tanda kutip tunggal pembuka itu bila karakter berikutnya adalah salah satu dari `=`, `+`, `-`, `@`, `\t`, atau `\r`:

   ```js
   const unguard = (value) => (/^'[=+\-@\t\r]/.test(value) ? value.slice(1) : value);
   ```

3. **Baris sebelum rantai:** baris dengan `status_rantai === "sebelum rantai"` (atau `hash` kosong) berasal dari data sebelum migrasi rantai hash. Baris tersebut dilewati saat verifikasi hash dan tidak memutus rantai baru.

## 3. Format kanonik dan perhitungan ulang satu baris

Sesuai `computeAuditHash` di `src/server/audit.ts`, payload hash adalah serialisasi JSON (`JSON.stringify`, tanpa spasi tambahan) dari array 12 elemen dengan urutan tepat berikut:

```json
[
  "prev_hash",
  1,
  "facility_id",
  "2026-12-09T07:00:00.000Z",
  "actor_id",
  "pelaku",
  "peran",
  "kejadian",
  "entity_type",
  "kode",
  " related ",
  null
]
```

Aturan tipe tiap elemen:

- Elemen ke-2 (`seq`) harus bertipe **angka** (`Number(seq)`), bukan string.
- Elemen ke-4 (`waktu_utc`) adalah string **ISO 8601 UTC** dengan akhiran `Z` (sesuai `Date.prototype.toISOString()`).
- Elemen ke-12 (`keterangan`) adalah `null` bila sel kosong (`""`), selain itu string hasil `unguard`.

Hash baris dihitung dengan `SHA-256` atas byte UTF-8 payload JSON tersebut dalam heksadesimal huruf kecil, lalu dibandingkan dengan kolom `hash`:

```js
import { createHash } from "node:crypto";

function verifyRow(row) {
  const detail = unguard(row.keterangan);
  const payload = JSON.stringify([
    unguard(row.prev_hash),
    Number(unguard(row.seq)),
    unguard(row.facility_id),
    new Date(unguard(row.waktu_utc)).toISOString(),
    unguard(row.actor_id),
    unguard(row.pelaku),
    unguard(row.peran),
    unguard(row.kejadian),
    unguard(row.entity_type),
    unguard(row.kode),
    unguard(row.related),
    detail === "" ? null : detail,
  ]);
  const expected = createHash("sha256").update(payload, "utf8").digest("hex");
  return expected === row.hash;
}
```

Jika satu sel saja diubah di berkas CSV, hasil `expected` tidak akan cocok dengan `row.hash`.

## 4. Memeriksa kesinambungan rantai dan batasan potongan periode

Setelah seluruh baris `berantai` lulus pemeriksaan hash per baris:

1. Pastikan baris `berantai` terurut menurut `seq` menaik.
2. Jika terdapat baris dengan `seq === 1`, pastikan `prev_hash` bernilai `0000000000000000000000000000000000000000000000000000000000000000` (64 angka nol).
3. Untuk setiap dua baris berantai berurutan `(baris n-1, baris n)`:
   - Bila `seq` berurutan (`seq_n === seq_{n-1} + 1`), maka `prev_hash` baris `n` **wajib sama** dengan `hash` baris `n-1`.
   - Bila pada ekspor tanpa filter `kode` terdapat lompatan `seq` di tengah periode, berarti ada baris yang hilang dari berkas.

### Catatan potongan rantai (_slice_)

- **Ekspor per periode** adalah potongan dari rantai fasilitas. Baris berantai pertama pada potongan yang memiliki `seq > 1` **tidak dapat diverifikasi tautannya ke belakang** hanya dari berkas potongan tersebut; untuk memverifikasi `prev_hash`-nya diperlukan baris `seq - 1` dari periode sebelumnya (atau ekspor rentang tanggal yang lebih luas).
- **Ekspor dengan filter `kode`** hanya berisi baris yang terkait kode tersebut, sehingga `seq` wajar melompat. Hash tiap baris tetap dapat diverifikasi secara mandiri, sedangkan pemeriksaan kesinambungan penuh memerlukan ekspor tanpa filter `kode`.
