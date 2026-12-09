import Database from 'better-sqlite3';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET as healthGet } from '@/app/api/health/route';
import { ensureDailyBackup, listBackups, manualBackup, restoreTestBackup, verifyBackup } from '@/server/backup';
import { prisma } from '@/server/db';
import { actorByUsername } from './helpers';

function sha256File(path: string): string {
  return createHash('sha256').update(readFileSync(path)).digest('hex');
}

let backupDir: string;
const originalBackupDir = process.env.CSSD_BACKUP_DIR;

beforeEach(() => {
  backupDir = mkdtempSync(join(tmpdir(), 'cssd-backup-test-'));
  process.env.CSSD_BACKUP_DIR = backupDir;
});

afterEach(() => {
  if (originalBackupDir === undefined) {
    delete process.env.CSSD_BACKUP_DIR;
  } else {
    process.env.CSSD_BACKUP_DIR = originalBackupDir;
  }
  rmSync(backupDir, { recursive: true, force: true });
  vi.restoreAllMocks();
});

describe('verifikasi backup dan pemeriksaan kesehatan', () => {
  it('backup harian dan manual lolos verifikasi integritas dan menyimpan metadata', async () => {
    const admin = await actorByUsername('latihan.admin');

    const daily = await ensureDailyBackup();
    expect(daily).not.toBeNull();
    expect(daily?.verificationStatus).toBe('verified');
    expect(daily?.verifiedAt).toBeInstanceOf(Date);

    const manual = await manualBackup(admin);
    expect(manual.verificationStatus).toBe('verified');
    expect(manual.verifiedAt).toBeInstanceOf(Date);

    const listed = listBackups();
    expect(listed.length).toBe(2);
    expect(listed.every((item) => item.verificationStatus === 'verified' && item.verifiedAt !== null)).toBe(true);
  });

  it('berkas tanpa metadata berstatus belum terverifikasi', () => {
    const name = 'cssd-20261201-010000.db';
    writeFileSync(join(backupDir, name), 'dummy');

    const listed = listBackups();
    expect(listed).toHaveLength(1);
    expect(listed[0]?.verificationStatus).toBe('unverified');
    expect(listed[0]?.verifiedAt).toBeNull();
  });

  it('berkas rusak terdeteksi gagal, tidak dihapus, dan dicatat sebagai log JSON', async () => {
    const name = 'cssd-20261202-010000-manual.db';
    const filePath = join(backupDir, name);
    writeFileSync(filePath, 'bukan-berkas-sqlite-yang-sah');

    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    const result = await verifyBackup(name);
    expect(result.verificationStatus).toBe('failed');
    expect(result.verifiedAt).toBeInstanceOf(Date);
    expect(existsSync(filePath)).toBe(true);

    expect(errorSpy).toHaveBeenCalledTimes(1);
    const logged = JSON.parse(String(errorSpy.mock.calls[0]?.[0])) as Record<string, unknown>;
    expect(logged.level).toBe('error');
    expect(logged.task).toBe('backup-verify');

    const listed = listBackups();
    expect(listed[0]?.verificationStatus).toBe('failed');
  });

  it('endpoint kesehatan melaporkan ok saat backup terverifikasi masih baru dan tanpa detail sensitif', async () => {
    await ensureDailyBackup();

    const response = await healthGet();
    expect(response.status).toBe(200);
    const body = (await response.json()) as Record<string, unknown>;

    expect(body.status).toBe('ok');
    expect(body.database).toBe('ok');
    expect(typeof body.backupAgeHours).toBe('number');
    expect(typeof body.restoreTestAgeHours).toBe('number');
    expect(Object.keys(body).sort()).toEqual(['backupAgeHours', 'database', 'restoreTestAgeHours', 'status']);
  });

  it('endpoint kesehatan membalas 503 bila backup terverifikasi lebih tua dari 26 jam atau tidak ada', async () => {
    const emptyResponse = await healthGet();
    expect(emptyResponse.status).toBe(503);
    const emptyHealth = (await emptyResponse.json()) as Record<string, unknown>;
    expect(emptyHealth.status).toBe('degraded');
    expect(emptyHealth.database).toBe('ok');
    expect(emptyHealth.backupAgeHours).toBeNull();

    const daily = await ensureDailyBackup();
    expect(daily).not.toBeNull();
    const oldTime = new Date(Date.now() - 27 * 60 * 60 * 1000);
    const filePath = join(backupDir, daily!.name);
    utimesSync(filePath, oldTime, oldTime);
    writeFileSync(`${filePath}.meta.json`, JSON.stringify({ status: 'verified', verifiedAt: oldTime.toISOString() }));

    const staleResponse = await healthGet();
    expect(staleResponse.status).toBe(503);
    const staleHealth = (await staleResponse.json()) as Record<string, unknown>;
    expect(staleHealth.status).toBe('degraded');
    expect(staleHealth.database).toBe('ok');
    expect(staleHealth.backupAgeHours).toBeGreaterThan(26);
    expect(JSON.stringify(staleHealth)).not.toContain(backupDir);
  });

  it('endpoint kesehatan membalas 503 tanpa detail galat bila database tidak bisa dibaca', async () => {
    await ensureDailyBackup();
    vi.spyOn(prisma, '$queryRawUnsafe').mockRejectedValueOnce(new Error('SQLITE_CANTOPEN: /secret/path/prisma/dev.db'));

    const response = await healthGet();
    expect(response.status).toBe(503);
    const health = (await response.json()) as Record<string, unknown>;

    expect(health.status).toBe('degraded');
    expect(health.database).toBe('error');
    expect(JSON.stringify(health)).not.toContain('SQLITE_CANTOPEN');
    expect(JSON.stringify(health)).not.toContain('/secret/path');
  });

  it('uji restore otomatis pada backup sehat lulus tanpa mengubah berkas backup asli maupun database aktif', async () => {
    const daily = await ensureDailyBackup();
    expect(daily).not.toBeNull();
    expect(daily?.restoreTestStatus).toBe('passed');
    expect(daily?.restoreTestedAt).toBeInstanceOf(Date);

    const backupFile = join(backupDir, daily!.name);
    const backupHashBefore = sha256File(backupFile);
    const dbUrl = process.env.DATABASE_URL?.replace(/^file:/, '');
    const dbHashBefore = dbUrl && existsSync(dbUrl) ? sha256File(dbUrl) : null;

    const retested = await restoreTestBackup(daily!.name);
    expect(retested.restoreTestStatus).toBe('passed');
    expect(retested.restoreTestedAt).toBeInstanceOf(Date);
    expect(sha256File(backupFile)).toBe(backupHashBefore);
    if (dbHashBefore && dbUrl) {
      expect(sha256File(dbUrl)).toBe(dbHashBefore);
    }
  });

  it('uji restore gagal bila migrasi terakhir tidak ada dan health check membalas 503 tanpa membocorkan detail', async () => {
    const daily = await ensureDailyBackup();
    expect(daily).not.toBeNull();

    const backupFile = join(backupDir, daily!.name);
    const db = new Database(backupFile);
    db.prepare(
      'DELETE FROM _prisma_migrations WHERE migration_name = (SELECT migration_name FROM _prisma_migrations ORDER BY migration_name DESC LIMIT 1)',
    ).run();
    db.close();

    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const result = await restoreTestBackup(daily!.name);
    expect(result.restoreTestStatus).toBe('failed');
    expect(errorSpy).toHaveBeenCalledTimes(1);
    const logged = JSON.parse(String(errorSpy.mock.calls[0]?.[0])) as Record<string, unknown>;
    expect(logged.level).toBe('error');
    expect(logged.task).toBe('backup-restore-test');

    const response = await healthGet();
    expect(response.status).toBe(503);
    const body = (await response.json()) as Record<string, unknown>;
    expect(body.status).toBe('degraded');
    expect(JSON.stringify(body)).not.toContain(daily!.name);
    expect(JSON.stringify(body)).not.toContain(backupDir);
    expect(JSON.stringify(body)).not.toContain('migrasi');
  });

  it('uji restore gagal bila rantai hash audit pada salinan backup diubah', async () => {
    const admin = await actorByUsername('latihan.admin');
    const manual = await manualBackup(admin);
    const backupFile = join(backupDir, manual.name);

    const db = new Database(backupFile);
    const row = db.prepare('SELECT id FROM AuditEvent WHERE hash IS NOT NULL ORDER BY seq DESC LIMIT 1').get() as
      { id: string } | undefined;
    expect(row).toBeDefined();
    db.prepare('UPDATE AuditEvent SET action = ? WHERE id = ?').run('Aksi dipalsukan', row!.id);
    db.close();

    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const result = await restoreTestBackup(manual.name);
    expect(result.restoreTestStatus).toBe('failed');
    expect(errorSpy).toHaveBeenCalledTimes(1);
    const logged = JSON.parse(String(errorSpy.mock.calls[0]?.[0])) as Record<string, unknown>;
    expect(logged.task).toBe('backup-restore-test');
  });
});
