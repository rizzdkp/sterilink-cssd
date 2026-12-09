import { listBackups } from './backup';
import { prisma } from './db';

export const MAX_BACKUP_AGE_HOURS = 26;

export interface HealthStatus {
  status: 'ok' | 'degraded';
  database: 'ok' | 'error';
  backupAgeHours: number | null;
  restoreTestAgeHours: number | null;
}

async function defaultDbCheck(): Promise<void> {
  await prisma.$queryRawUnsafe('SELECT 1');
}

function hoursSince(refTime: Date): number {
  const ageMs = Math.max(0, Date.now() - refTime.getTime());
  return Math.round((ageMs / (60 * 60 * 1000)) * 10) / 10;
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
  let restoreTestAgeHours: number | null = null;
  let latestRestoreFailed = false;
  try {
    const backups = listBackups();
    const latestVerified = backups.find((file) => file.verificationStatus === 'verified');
    if (latestVerified) {
      backupAgeHours = hoursSince(latestVerified.verifiedAt ?? latestVerified.createdAt);
    }

    const testedBackups = backups
      .filter((file) => file.restoreTestStatus !== 'untested' && file.restoreTestedAt !== null)
      .sort((a, b) => b.restoreTestedAt!.getTime() - a.restoreTestedAt!.getTime());
    if (testedBackups[0]?.restoreTestStatus === 'failed') {
      latestRestoreFailed = true;
    }

    const latestPassedRestore = testedBackups.find((file) => file.restoreTestStatus === 'passed');
    if (latestPassedRestore?.restoreTestedAt) {
      restoreTestAgeHours = hoursSince(latestPassedRestore.restoreTestedAt);
    }
  } catch {
    backupAgeHours = null;
    restoreTestAgeHours = null;
  }

  const backupHealthy = backupAgeHours !== null && backupAgeHours <= MAX_BACKUP_AGE_HOURS;
  const restoreTestHealthy = !latestRestoreFailed && restoreTestAgeHours !== null && restoreTestAgeHours <= MAX_BACKUP_AGE_HOURS;
  const status: 'ok' | 'degraded' = database === 'ok' && backupHealthy && restoreTestHealthy ? 'ok' : 'degraded';

  return { status, database, backupAgeHours, restoreTestAgeHours };
}
