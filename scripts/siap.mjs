// Menyiapkan clone ini untuk satu anggota tim dalam satu perintah: `pnpm siap`.
// Identitas commit diambil dari akun yang login di GitHub CLI, sehingga commit
// anggota dan agen yang dijalankannya selalu tercatat atas username yang benar.
//   pnpm siap          menyetel identitas, hook git, dan database lokal
//   pnpm siap --cek    hanya menampilkan apa yang akan disetel
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';

const dryRun = process.argv.includes('--cek');
const WINDOWS_GH = 'C:\\Program Files\\GitHub CLI\\gh.exe';

function findGh() {
  for (const candidate of ['gh', WINDOWS_GH]) {
    if (candidate === WINDOWS_GH && !existsSync(candidate)) continue;
    try {
      execFileSync(candidate, ['--version'], { stdio: 'ignore' });
      return candidate;
    } catch {
      // Coba kandidat berikutnya.
    }
  }
  return null;
}

function fail(message) {
  console.error(`\nBelum siap: ${message}\n`);
  process.exit(1);
}

const gh = findGh();
if (!gh) fail('GitHub CLI belum terpasang. Pasang dari https://cli.github.com lalu jalankan lagi.');

const ghRun = (args) => execFileSync(gh, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

let login;
let id;
try {
  [id, login] = ghRun(['api', 'user', '--jq', '.id,.login']).split(/\r?\n/);
} catch {
  fail('belum login ke GitHub. Jalankan `gh auth login`, lalu `pnpm siap` lagi.');
}
const email = `${id}+${login}@users.noreply.github.com`;

let canPush = true;
try {
  const repo = ghRun(['repo', 'view', '--json', 'nameWithOwner', '--jq', '.nameWithOwner']);
  canPush = ghRun(['api', `repos/${repo}`, '--jq', '.permissions.push']) === 'true';
} catch {
  // Tanpa remote GitHub; lewati pemeriksaan akses.
}

console.log(`Akun GitHub   : @${login}`);
console.log(`Nama commit   : ${login}`);
console.log(`Email commit  : ${email}`);
if (!canPush) console.log(`Perhatian     : @${login} belum punya akses tulis. Minta pemilik repo mengundang akun ini.`);

if (dryRun) {
  console.log('\nMode --cek: tidak ada yang diubah.');
  process.exit(0);
}

execFileSync('git', ['config', 'user.name', login]);
execFileSync('git', ['config', 'user.email', email]);
execFileSync('git', ['config', 'core.hooksPath', '.githooks']);
console.log('Hook git      : aktif');

const db = spawnSync('pnpm', ['db:setup'], { stdio: 'inherit', shell: process.platform === 'win32' });
if (db.status !== 0) fail('database lokal gagal disiapkan. Lihat pesan di atas.');

console.log(`\nSiap. Commit Anda dan agen yang Anda jalankan di clone ini tercatat sebagai @${login}.`);
console.log('Berikutnya: `pnpm dev`, atau beri agen tugas dari issue (lihat docs/HANDOFF.md).');
