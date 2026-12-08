// Zona waktu fasilitas di Indonesia tidak memakai musim panas, jadi selisihnya tetap.
const OFFSET_HOURS: Record<string, number> = {
  'Asia/Jakarta': 7,
  'Asia/Makassar': 8,
  'Asia/Jayapura': 9,
};

const LOCAL = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;

/** Ubah nilai input datetime-local ("2026-11-17T08:30") di zona fasilitas menjadi waktu UTC. */
export function fromFacilityLocal(value: string, timeZone: string): Date {
  const match = LOCAL.exec(value.trim());
  const offset = OFFSET_HOURS[timeZone];
  if (!match || offset === undefined) return new Date(Number.NaN);
  const [, year, month, day, hour, minute] = match.map(Number) as number[];
  return new Date(Date.UTC(year!, month! - 1, day!, hour! - offset, minute!));
}

/** Nilai datetime-local di zona fasilitas, untuk mengisi bawaan input waktu. */
export function toFacilityLocal(date: Date, timeZone: string): string {
  const offset = OFFSET_HOURS[timeZone] ?? 0;
  return new Date(date.getTime() + offset * 3_600_000).toISOString().slice(0, 16);
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** Awal hari (00.00) di zona fasilitas, dalam UTC. Dipakai filter periode laporan. */
export function facilityDayStart(isoDate: string, timeZone: string): Date {
  return fromFacilityLocal(`${isoDate}T00:00`, timeZone);
}

/** Selisih hari kalender dari `now` ke `target` dalam zona waktu fasilitas. */
export function facilityDaysUntil(target: Date, now: Date, timeZone: string): number {
  const todayStart = facilityDayStart(toFacilityLocal(now, timeZone).slice(0, 10), timeZone);
  const targetStart = facilityDayStart(toFacilityLocal(target, timeZone).slice(0, 10), timeZone);
  return Math.round((targetStart.getTime() - todayStart.getTime()) / DAY_MS);
}

/**
 * Batas atas eksklusif (UTC) untuk "dalam N hari ke depan" di zona fasilitas:
 * pukul 00.00 pada hari kalender (hari ini + N + 1) zona fasilitas.
 */
export function facilityDaysCutoff(now: Date, days: number, timeZone: string): Date {
  const todayStart = facilityDayStart(toFacilityLocal(now, timeZone).slice(0, 10), timeZone);
  return new Date(todayStart.getTime() + (days + 1) * DAY_MS);
}
