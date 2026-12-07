import { listBackups } from './backup';
import { prisma } from './db';

export const MAX_BACKUP_AGE_HOURS = 26;

export interface HealthStatus {
  status: 'ok' | 'degraded';
  database: 'ok' | 'error';
  backupAgeHours: number | null;
}

async function defaultDbCheck(): Promise<void> {
  await prisma.$queryRawUnsafe('SELECT 1');
}

/**
 * Status kesehatan ringkas untuk pemantauan TI rumah sakit.
 * Tidak memuat nama fasilitas, pengguna, path berkas, versi pustaka, atau detail galat.
 */
export async function getHealthStatus(dbCheck: () => Promise<void> = defaultDbCheck): Promise<HealthStatus> {
  let database: 'ok' | 'error' = 'ok';
  try {
    await dbCheck();
  } catch {
    database = 'error';
  }

  let backupAgeHours: number | null = null;
  try {
    const latestVerified = listBackups().find((file) => file.verificationStatus === 'verified');
    if (latestVerified) {
      const refTime = latestVerified.verifiedAt ?? latestVerified.createdAt;
      const ageMs = Math.max(0, Date.now() - refTime.getTime());
      backupAgeHours = Math.round((ageMs / (60 * 60 * 1000)) * 10) / 10;
    }
  } catch {
    backupAgeHours = null;
  }

  const backupHealthy = backupAgeHours !== null && backupAgeHours <= MAX_BACKUP_AGE_HOURS;
  const status: 'ok' | 'degraded' = database === 'ok' && backupHealthy ? 'ok' : 'degraded';

  return { status, database, backupAgeHours };
}
