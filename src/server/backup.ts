import Database from 'better-sqlite3';
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { writeAuditEvent } from './audit';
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

interface BackupMeta {
  status: 'verified' | 'failed';
  verifiedAt: string;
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
}

function metaPathFor(filePath: string): string {
  return `${filePath}.meta.json`;
}

function readBackupMeta(filePath: string): { verificationStatus: BackupVerificationStatus; verifiedAt: Date | null } {
  const metaPath = metaPathFor(filePath);
  if (!existsSync(metaPath)) return { verificationStatus: 'unverified', verifiedAt: null };
  try {
    const raw = JSON.parse(readFileSync(metaPath, 'utf8')) as Partial<BackupMeta>;
    if ((raw.status === 'verified' || raw.status === 'failed') && typeof raw.verifiedAt === 'string') {
      const parsed = new Date(raw.verifiedAt);
      if (!Number.isNaN(parsed.getTime())) {
        return { verificationStatus: raw.status, verifiedAt: parsed };
      }
    }
  } catch {
    // Metadata rusak diperlakukan sebagai belum terverifikasi.
  }
  return { verificationStatus: 'unverified', verifiedAt: null };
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

  const meta: BackupMeta = { status, verifiedAt: verifiedAt.toISOString() };
  writeFileSync(metaPathFor(filePath), JSON.stringify(meta));

  if (status === 'failed') {
    console.error(JSON.stringify({ level: 'error', task: 'backup-verify', file: name, message: failureReason }));
  }

  return { verificationStatus: status, verifiedAt };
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
  return {
    name,
    size: info.size,
    createdAt: info.mtime,
    verificationStatus: verification.verificationStatus,
    verifiedAt: verification.verifiedAt,
  };
}

/** Memverifikasi berkas backup yang sudah ada secara read-only dan memperbarui metadatanya. */
export async function verifyBackup(name: string): Promise<BackupFile> {
  const path = backupPath(name);
  const verification = verifyBackupFile(path, name);
  const info = statSync(path);
  return {
    name,
    size: info.size,
    createdAt: info.mtime,
    verificationStatus: verification.verificationStatus,
    verifiedAt: verification.verifiedAt,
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
  return createBackup('daily');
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
