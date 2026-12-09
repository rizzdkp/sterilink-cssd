import Database from 'better-sqlite3';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { computeAuditHash, GENESIS_HASH, writeAuditEvent } from './audit';
import { prisma } from './db';
import type { Actor } from './identity';
import { DomainError, requireCapability } from './workflow';

export function getBackupDir(): string {
  return resolve(/* turbopackIgnore: true */ process.cwd(), process.env.CSSD_BACKUP_DIR ?? 'backups');
}

// Folder backup di server. Arahkan ke disk lain atau folder yang ikut dicadangkan TI rumah sakit.
export const BACKUP_DIR = getBackupDir();
const RETENTION_DAYS = Number(process.env.CSSD_BACKUP_RETENTION_DAYS ?? 14);
export const BACKUP_NAME = /^cssd-\d{8}-\d{6}(-manual)?\.db$/;

export type BackupVerificationStatus = 'verified' | 'failed' | 'unverified';
export type BackupRestoreTestStatus = 'passed' | 'failed' | 'untested';

interface BackupMeta {
  status?: 'verified' | 'failed';
  verifiedAt?: string;
  restoreTestStatus?: 'passed' | 'failed';
  restoreTestedAt?: string;
  restoreTestReason?: string;
}

function stamp(date: Date): string {
  return date.toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
}

export interface BackupFile {
  name: string;
  size: number;
  createdAt: Date;
  verificationStatus: BackupVerificationStatus;
  verifiedAt: Date | null;
  restoreTestStatus: BackupRestoreTestStatus;
  restoreTestedAt: Date | null;
}

function metaPathFor(filePath: string): string {
  return `${filePath}.meta.json`;
}

function readRawMeta(filePath: string): BackupMeta {
  const metaPath = metaPathFor(filePath);
  if (!existsSync(metaPath)) return {};
  try {
    const raw = JSON.parse(readFileSync(metaPath, 'utf8')) as Partial<BackupMeta>;
    return typeof raw === 'object' && raw !== null ? raw : {};
  } catch {
    return {};
  }
}

function parseMetaDate(value: unknown): Date | null {
  if (typeof value !== 'string') return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function readBackupMeta(filePath: string): {
  verificationStatus: BackupVerificationStatus;
  verifiedAt: Date | null;
  restoreTestStatus: BackupRestoreTestStatus;
  restoreTestedAt: Date | null;
} {
  const raw = readRawMeta(filePath);
  const verifiedAt = parseMetaDate(raw.verifiedAt);
  const verificationStatus: BackupVerificationStatus =
    (raw.status === 'verified' || raw.status === 'failed') && verifiedAt !== null ? raw.status : 'unverified';

  const restoreTestedAt = parseMetaDate(raw.restoreTestedAt);
  const restoreTestStatus: BackupRestoreTestStatus =
    (raw.restoreTestStatus === 'passed' || raw.restoreTestStatus === 'failed') && restoreTestedAt !== null
      ? raw.restoreTestStatus
      : 'untested';

  return {
    verificationStatus,
    verifiedAt: verificationStatus === 'unverified' ? null : verifiedAt,
    restoreTestStatus,
    restoreTestedAt: restoreTestStatus === 'untested' ? null : restoreTestedAt,
  };
}

function writeBackupMeta(filePath: string, patch: Partial<BackupMeta>): void {
  const existing = readRawMeta(filePath);
  const next: BackupMeta = { ...existing, ...patch };
  if (patch.restoreTestStatus === 'passed') {
    delete next.restoreTestReason;
  }
  writeFileSync(metaPathFor(filePath), JSON.stringify(next));
}

function verifyBackupFile(filePath: string, name: string): { verificationStatus: 'verified' | 'failed'; verifiedAt: Date } {
  const verifiedAt = new Date();
  let status: 'verified' | 'failed' = 'failed';
  let failureReason = 'Hasil pemeriksaan integritas tidak valid.';
  let db: Database.Database | null = null;

  try {
    db = new Database(filePath, { readonly: true, fileMustExist: true });
    const result = db.pragma('integrity_check', { simple: true });
    if (result === 'ok') {
      status = 'verified';
    } else {
      failureReason = `PRAGMA integrity_check mengembalikan ${String(result)}`;
    }
  } catch (error) {
    failureReason = error instanceof Error ? error.message : 'Gagal membuka berkas backup.';
  } finally {
    try {
      db?.close();
    } catch {
      // Abaikan galat saat menutup koneksi read-only.
    }
  }

  writeBackupMeta(filePath, { status, verifiedAt: verifiedAt.toISOString() });

  if (status === 'failed') {
    console.error(JSON.stringify({ level: 'error', task: 'backup-verify', file: name, message: failureReason }));
  }

  return { verificationStatus: status, verifiedAt };
}

function getLatestKnownMigration(): string | null {
  const migrationsDir = resolve(/* turbopackIgnore: true */ process.cwd(), 'prisma', 'migrations');
  if (!existsSync(migrationsDir)) return null;
  const migrations = readdirSync(migrationsDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && /^\d+_/.test(entry.name))
    .map((entry) => entry.name)
    .sort();
  return migrations.at(-1) ?? null;
}

interface SqliteAuditRow {
  facilityId: string;
  occurredAt: string | number;
  actorId: string;
  actorName: string;
  actorRole: string;
  action: string;
  entityType: string;
  entityCode: string;
  related: string;
  detail: string | null;
  seq: number | null;
  prevHash: string | null;
  hash: string | null;
}

function verifyAuditChainInSqlite(db: Database.Database): string | null {
  const rows = db
    .prepare(
      `SELECT facilityId, occurredAt, actorId, actorName, actorRole, action, entityType, entityCode, related, detail, seq, prevHash, hash
       FROM AuditEvent
       WHERE hash IS NOT NULL
       ORDER BY facilityId ASC, seq ASC, occurredAt ASC, id ASC`,
    )
    .all() as SqliteAuditRow[];

  let currentFacility: string | null = null;
  let expectedSeq = 1;
  let expectedPrevHash = GENESIS_HASH;

  for (const row of rows) {
    if (row.facilityId !== currentFacility) {
      currentFacility = row.facilityId;
      expectedSeq = 1;
      expectedPrevHash = GENESIS_HASH;
    }

    if (row.seq !== expectedSeq || row.prevHash !== expectedPrevHash) {
      return `Rantai hash audit terputus pada ${row.entityCode} (urutan atau prevHash tidak cocok).`;
    }

    const occurredAt = new Date(row.occurredAt);
    const expectedHash = computeAuditHash({
      prevHash: expectedPrevHash,
      seq: expectedSeq,
      facilityId: row.facilityId,
      occurredAt,
      actorId: row.actorId,
      actorName: row.actorName,
      actorRole: row.actorRole,
      action: row.action,
      entityType: row.entityType,
      entityCode: row.entityCode,
      related: row.related,
      detail: row.detail,
    });

    if (row.hash !== expectedHash) {
      return `Isi kejadian audit pada ${row.entityCode} tidak sesuai dengan hash tersimpan.`;
    }

    expectedSeq += 1;
    expectedPrevHash = row.hash;
  }

  return null;
}

function runRestoreChecks(tempCopyPath: string): string | null {
  let db: Database.Database | null = null;
  try {
    db = new Database(tempCopyPath, { readonly: true, fileMustExist: true });

    const latestMigration = getLatestKnownMigration();
    if (latestMigration) {
      const migrationRow = db
        .prepare(
          `SELECT migration_name FROM _prisma_migrations
           WHERE migration_name = ? AND finished_at IS NOT NULL AND rolled_back_at IS NULL
           LIMIT 1`,
        )
        .get(latestMigration) as { migration_name: string } | undefined;
      if (!migrationRow) {
        return `Migrasi terakhir (${latestMigration}) tidak ditemukan di salinan backup.`;
      }
    }

    const facilityCount = (db.prepare('SELECT COUNT(*) AS count FROM Facility').get() as { count: number }).count;
    const userCount = (db.prepare('SELECT COUNT(*) AS count FROM User').get() as { count: number }).count;
    if (facilityCount < 1 || userCount < 1) {
      return `Tabel inti kosong pada salinan backup (Facility=${facilityCount}, User=${userCount}).`;
    }

    return verifyAuditChainInSqlite(db);
  } catch (error) {
    return error instanceof Error ? error.message : 'Gagal membaca salinan backup saat uji restore.';
  } finally {
    try {
      db?.close();
    } catch {
      // Abaikan galat saat menutup koneksi read-only.
    }
  }
}

/**
 * Menguji pemulihan berkas backup pada salinan di direktori sementara di luar folder backup.
 * Tidak pernah membuka atau mengubah berkas backup asli maupun database aktif.
 */
export async function restoreTestBackup(name: string): Promise<BackupFile> {
  const sourcePath = backupPath(name);
  const testedAt = new Date();
  const tempDir = mkdtempSync(join(tmpdir(), 'cssd-restore-test-'));
  const tempCopyPath = join(tempDir, name);

  let failureReason: string | null = null;
  try {
    copyFileSync(sourcePath, tempCopyPath);
    failureReason = runRestoreChecks(tempCopyPath);
  } catch (error) {
    failureReason = error instanceof Error ? error.message : 'Gagal menyalin berkas backup untuk uji restore.';
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }

  const restoreTestStatus: 'passed' | 'failed' = failureReason === null ? 'passed' : 'failed';
  writeBackupMeta(sourcePath, {
    restoreTestStatus,
    restoreTestedAt: testedAt.toISOString(),
    ...(failureReason !== null ? { restoreTestReason: failureReason } : {}),
  });

  if (failureReason !== null) {
    console.error(JSON.stringify({ level: 'error', task: 'backup-restore-test', file: name, message: failureReason }));
  }

  const info = statSync(sourcePath);
  const meta = readBackupMeta(sourcePath);
  return {
    name,
    size: info.size,
    createdAt: info.mtime,
    verificationStatus: meta.verificationStatus,
    verifiedAt: meta.verifiedAt,
    restoreTestStatus: meta.restoreTestStatus,
    restoreTestedAt: meta.restoreTestedAt,
  };
}

export function listBackups(): BackupFile[] {
  const dir = getBackupDir();
  mkdirSync(dir, { recursive: true });
  return readdirSync(dir)
    .filter((name) => BACKUP_NAME.test(name))
    .map((name) => {
      const filePath = join(dir, name);
      const info = statSync(filePath);
      const meta = readBackupMeta(filePath);
      return {
        name,
        size: info.size,
        createdAt: info.mtime,
        verificationStatus: meta.verificationStatus,
        verifiedAt: meta.verifiedAt,
        restoreTestStatus: meta.restoreTestStatus,
        restoreTestedAt: meta.restoreTestedAt,
      };
    })
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
}

/**
 * Salinan database yang konsisten (VACUUM INTO) tanpa menghentikan aplikasi.
 * Nama berkas dibuat aplikasi, bukan dari masukan pengguna.
 */
export async function createBackup(kind: 'daily' | 'manual'): Promise<BackupFile> {
  const dir = getBackupDir();
  mkdirSync(dir, { recursive: true });
  const name = `cssd-${stamp(new Date())}${kind === 'manual' ? '-manual' : ''}.db`;
  const target = join(dir, name);
  await prisma.$executeRawUnsafe(`VACUUM INTO '${target.replace(/'/g, "''")}'`);
  const verification = verifyBackupFile(target, name);
  pruneBackups();
  const info = statSync(target);
  const meta = readBackupMeta(target);
  return {
    name,
    size: info.size,
    createdAt: info.mtime,
    verificationStatus: verification.verificationStatus,
    verifiedAt: verification.verifiedAt,
    restoreTestStatus: meta.restoreTestStatus,
    restoreTestedAt: meta.restoreTestedAt,
  };
}

/** Memverifikasi berkas backup yang sudah ada secara read-only dan memperbarui metadatanya. */
export async function verifyBackup(name: string): Promise<BackupFile> {
  const path = backupPath(name);
  const verification = verifyBackupFile(path, name);
  const info = statSync(path);
  const meta = readBackupMeta(path);
  return {
    name,
    size: info.size,
    createdAt: info.mtime,
    verificationStatus: verification.verificationStatus,
    verifiedAt: verification.verifiedAt,
    restoreTestStatus: meta.restoreTestStatus,
    restoreTestedAt: meta.restoreTestedAt,
  };
}

/** Hapus backup lebih tua dari masa retensi. Hanya berkas berpola backup di dalam folder backup. */
function pruneBackups() {
  const root = realpathSync(getBackupDir());
  const cutoff = Date.now() - RETENTION_DAYS * 24 * 60 * 60 * 1000;
  for (const file of listBackups()) {
    const path = realpathSync(join(root, file.name));
    // Target harus berada langsung di folder backup dan bernama sesuai pola aplikasi.
    if (!path.startsWith(root) || !BACKUP_NAME.test(file.name)) continue;
    if (file.createdAt.getTime() < cutoff) {
      unlinkSync(path);
      const meta = metaPathFor(path);
      if (existsSync(meta)) unlinkSync(meta);
    }
  }
}

/** Backup harian: dibuat bila belum ada backup otomatis untuk tanggal hari ini (UTC). */
export async function ensureDailyBackup(): Promise<BackupFile | null> {
  const today = stamp(new Date()).slice(0, 8);
  if (listBackups().some((file) => file.name.startsWith(`cssd-${today}`) && !file.name.includes('manual'))) return null;
  if ((await prisma.facility.count()) === 0) return null;
  const created = await createBackup('daily');
  return restoreTestBackup(created.name);
}

export async function manualBackup(actor: Actor): Promise<BackupFile> {
  requireCapability(actor, 'backup:manage');
  const file = await createBackup('manual');
  await prisma.$transaction((tx) =>
    writeAuditEvent(tx, {
      facilityId: actor.facilityId,
      actorId: actor.id,
      actorName: actor.name,
      actorRole: actor.roleLabel,
      action: 'Backup dibuat',
      entityType: 'BACKUP',
      entityCode: file.name,
      related: ` ${file.name} `,
      detail: `${Math.round(file.size / 1024)} KB (${file.verificationStatus === 'verified' ? 'terverifikasi' : 'gagal verifikasi'}).`,
    }),
  );
  return file;
}

/** Jalur berkas backup yang aman untuk diunduh, atau galat bila nama tidak sah. */
export function backupPath(name: string): string {
  if (!BACKUP_NAME.test(name)) throw new DomainError('CSSD_NOT_FOUND', 'Berkas backup tidak ditemukan.');
  const path = join(getBackupDir(), name);
  try {
    statSync(path);
  } catch {
    throw new DomainError('CSSD_NOT_FOUND', 'Berkas backup tidak ditemukan.');
  }
  return path;
}
