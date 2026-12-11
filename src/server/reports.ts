// Laporan operasional (PRD P-15) dan ekspor CSV (P-15, P-16). Setiap angka
// disajikan dengan pembilang dan penyebutnya, dalam periode zona fasilitas.
import { LOSS_KIND, LOSS_ORIGIN, LOSS_STATUS } from '@/lib/labels';
import { writeAuditEvent } from './audit';
import { prisma } from './db';
import type { Actor } from './identity';
import { facilityDayStart, toFacilityLocal } from './time';
import { DomainError, requireCapability } from './workflow';

const DAY_MS = 24 * 60 * 60 * 1000;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export interface Period {
  from: string;
  to: string;
  start: Date;
  end: Date;
}

/** Periode laporan: tanggal awal dan akhir (inklusif) di zona fasilitas. Bawaan 30 hari terakhir. */
export function resolvePeriod(timeZone: string, from?: string, to?: string): Period {
  const today = toFacilityLocal(new Date(), timeZone).slice(0, 10);
  const end = to && DATE.test(to) ? to : today;
  const startDefault = toFacilityLocal(new Date(facilityDayStart(end, timeZone).getTime() - 29 * DAY_MS), timeZone).slice(0, 10);
  const start = from && DATE.test(from) ? from : startDefault;
  const startAt = facilityDayStart(start, timeZone);
  const endAt = new Date(facilityDayStart(end, timeZone).getTime() + DAY_MS);
  if (Number.isNaN(startAt.getTime()) || Number.isNaN(endAt.getTime()) || startAt >= endAt) {
    throw new DomainError('CSSD_VALIDATION', 'Periode tidak valid: tanggal awal harus sebelum tanggal akhir.');
  }
  if (endAt.getTime() - startAt.getTime() > 366 * DAY_MS) throw new DomainError('CSSD_VALIDATION', 'Periode maksimal satu tahun.');
  return { from: start, to: end, start: startAt, end: endAt };
}

function percentile(sorted: number[], p: number): number | null {
  if (sorted.length === 0) return null;
  const index = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[Math.max(0, index)]!;
}

export interface Ratio {
  numerator: number;
  denominator: number;
}

export interface UnitTimelinessRow {
  unit: string;
  unitName: string;
  ratio: Ratio;
  late: number;
  pending: number;
}

export interface RequestTimelinessReport {
  overall: Ratio;
  late: number;
  pending: number;
  cancelled: number;
  byUnit: UnitTimelinessRow[];
}

export const TREND_RANGES = ['3', '6', '12', 'period'] as const;
export type TrendRange = (typeof TREND_RANGES)[number];

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'] as const;

export interface MonthlyBucket {
  /** Kunci bulan kalender fasilitas, format YYYY-MM. */
  month: string;
  /** Label singkat bahasa Indonesia, misalnya "Okt 2026". */
  label: string;
  /** Tanggal awal dan akhir inklusif dalam zona fasilitas (YYYY-MM-DD). */
  from: string;
  to: string;
  /** Batas UTC [start, end) yang dihitung di zona waktu fasilitas. */
  start: Date;
  end: Date;
}

export interface TrendPoint extends MonthlyBucket {
  volume: {
    received: number;
    packed: number;
    released: number;
    rejectedLoads: number;
    dispatched: number;
    recallsOpened: number;
    recallsClosed: number;
  };
  turnaround: {
    n: number;
    median: number | null;
    p90: number | null;
  };
  cleaningFail: Ratio;
  inspectionFail: Ratio;
  unitRejected: Ratio;
}

export interface ReportTrend {
  timeZone: string;
  period: Period;
  points: TrendPoint[];
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

function formatIsoDate(year: number, month: number, day: number): string {
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

function parseIsoDate(isoDate: string): { year: number; month: number; day: number } {
  const [year, month, day] = isoDate.split('-').map(Number) as [number, number, number];
  return { year, month, day };
}

function lastDayOfMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function nextIsoDate(isoDate: string): string {
  const { year, month, day } = parseIsoDate(isoDate);
  const next = new Date(Date.UTC(year, month - 1, day + 1));
  return formatIsoDate(next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate());
}

export function parseTrendRange(value?: string): TrendRange {
  return value && (TREND_RANGES as readonly string[]).includes(value) ? (value as TrendRange) : '6';
}

/** Rentang periode untuk grafik tren: N bulan terakhir sampai tanggal akhir periode, atau sama persis dengan periode filter. */
export function resolveTrendPeriod(timeZone: string, basePeriod: Period, range: TrendRange = '6'): Period {
  if (range === 'period') return basePeriod;
  const months = Number(range);
  const endParts = parseIsoDate(basePeriod.to);
  const startMonthIndex = endParts.year * 12 + (endParts.month - 1) - (months - 1);
  const startYear = Math.floor(startMonthIndex / 12);
  const startMonth = (startMonthIndex % 12) + 1;
  return resolvePeriod(timeZone, formatIsoDate(startYear, startMonth, 1), basePeriod.to);
}

/** Membagi periode laporan menjadi ember per bulan kalender di zona waktu fasilitas (data tetap disimpan UTC). */
export function resolveMonthlyBuckets(timeZone: string, period: Period): MonthlyBucket[] {
  const startParts = parseIsoDate(period.from);
  const endParts = parseIsoDate(period.to);
  const buckets: MonthlyBucket[] = [];
  let year = startParts.year;
  let month = startParts.month;

  while (year < endParts.year || (year === endParts.year && month <= endParts.month)) {
    const monthKey = `${year}-${pad2(month)}`;
    const monthStartIso = `${monthKey}-01`;
    const monthEndIso = formatIsoDate(year, month, lastDayOfMonth(year, month));
    const from = period.from > monthStartIso ? period.from : monthStartIso;
    const to = period.to < monthEndIso ? period.to : monthEndIso;
    const start = facilityDayStart(from, timeZone);
    const end = facilityDayStart(nextIsoDate(to), timeZone);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
      throw new DomainError('CSSD_VALIDATION', 'Zona waktu fasilitas tidak valid untuk perhitungan tren.');
    }
    buckets.push({
      month: monthKey,
      label: `${MONTH_NAMES[month - 1]} ${year}`,
      from,
      to,
      start,
      end,
    });
    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
  }
  return buckets;
}

/** Waktu putar per paket: tray diterima sampai batch-nya dilepas. */
async function turnaroundRows(facilityId: string, period: Period) {
  const packages = await prisma.package.findMany({
    where: { facilityId, load: { releasedAt: { gte: period.start, lt: period.end } }, case: { isNot: null } },
    include: { load: true, case: { include: { originUnit: true } }, setTemplate: true },
    orderBy: { code: 'asc' },
  });
  return packages
    .filter((item) => item.case && item.load?.releasedAt)
    .map((item) => ({
      packageCode: item.code,
      setName: item.setTemplate?.name ?? '',
      unit: item.case!.originUnit.code,
      caseCode: item.case!.code,
      loadCode: item.load!.code,
      receivedAt: item.case!.receivedAt,
      releasedAt: item.load!.releasedAt!,
      hours: (item.load!.releasedAt!.getTime() - item.case!.receivedAt.getTime()) / 3_600_000,
    }));
}

type TimelinessOutcome = 'ON_TIME' | 'LATE' | 'PENDING';

interface TimelinessRow {
  requestCode: string;
  unit: string;
  unitName: string;
  setName: string;
  quantity: number;
  fulfilled: number;
  priority: string;
  neededBy: Date;
  fulfilledAt: Date | null;
  status: string;
  outcome: TimelinessOutcome;
}

/**
 * Rincian ketepatan waktu permintaan unit (PRD CSSD-10, CSSD-02):
 * Pembilang = permintaan yang seluruh jumlahnya terkirim sebelum atau tepat neededBy.
 * Penyebut = permintaan yang neededBy-nya jatuh di periode ini dan tidak dibatalkan.
 * Permintaan belum terpenuhi saat neededBy lewat dihitung terlambat.
 */
async function requestTimelinessData(facilityId: string, period: Period, now: Date) {
  const requests = await prisma.unitRequest.findMany({
    where: { facilityId, neededBy: { gte: period.start, lt: period.end } },
    include: {
      unit: true,
      setTemplate: true,
      handovers: { select: { dispatchedAt: true }, orderBy: { dispatchedAt: 'asc' } },
    },
    orderBy: [{ neededBy: 'asc' }, { code: 'asc' }],
  });

  let cancelled = 0;
  const rows: TimelinessRow[] = [];

  for (const req of requests) {
    if (req.status === 'CANCELLED') {
      cancelled += 1;
      continue;
    }
    const isFulfilled = req.status === 'FULFILLED' && req.fulfilled >= req.quantity && req.handovers.length > 0;
    const fulfilledAt = isFulfilled ? req.handovers[req.handovers.length - 1]!.dispatchedAt : null;
    let outcome: TimelinessOutcome;
    if (fulfilledAt && fulfilledAt.getTime() <= req.neededBy.getTime()) {
      outcome = 'ON_TIME';
    } else if (fulfilledAt || req.neededBy.getTime() <= now.getTime()) {
      outcome = 'LATE';
    } else {
      outcome = 'PENDING';
    }
    rows.push({
      requestCode: req.code,
      unit: req.unit.code,
      unitName: req.unit.name,
      setName: req.setTemplate.name,
      quantity: req.quantity,
      fulfilled: req.fulfilled,
      priority: req.priority,
      neededBy: req.neededBy,
      fulfilledAt,
      status: req.status,
      outcome,
    });
  }

  return { rows, cancelled };
}

function summarizeTimeliness(rows: TimelinessRow[], cancelled: number): RequestTimelinessReport {
  let onTime = 0;
  let late = 0;
  let pending = 0;
  const unitMap = new Map<string, UnitTimelinessRow>();

  for (const row of rows) {
    let unitRow = unitMap.get(row.unit);
    if (!unitRow) {
      unitRow = { unit: row.unit, unitName: row.unitName, ratio: { numerator: 0, denominator: 0 }, late: 0, pending: 0 };
      unitMap.set(row.unit, unitRow);
    }
    unitRow.ratio.denominator += 1;
    if (row.outcome === 'ON_TIME') {
      onTime += 1;
      unitRow.ratio.numerator += 1;
    } else if (row.outcome === 'LATE') {
      late += 1;
      unitRow.late += 1;
    } else {
      pending += 1;
      unitRow.pending += 1;
    }
  }

  const byUnit = [...unitMap.values()].sort((a, b) => b.ratio.denominator - a.ratio.denominator || a.unit.localeCompare(b.unit));
  return {
    overall: { numerator: onTime, denominator: rows.length },
    late,
    pending,
    cancelled,
    byUnit,
  };
}

/** Indikator ketepatan waktu permintaan unit per periode dan per unit. */
export async function getRequestTimeliness(actor: Actor, period: Period, now = new Date()): Promise<RequestTimelinessReport> {
  requireCapability(actor, 'report:read');
  const { rows, cancelled } = await requestTimelinessData(actor.facilityId, period, now);
  return summarizeTimeliness(rows, cancelled);
}

export async function getReport(actor: Actor, period: Period, now = new Date()) {
  requireCapability(actor, 'report:read');
  const facilityId = actor.facilityId;
  const inPeriod = { gte: period.start, lt: period.end };
  const [
    received,
    packed,
    released,
    dispatched,
    cleaning,
    cleaningFail,
    inspections,
    inspectionFail,
    acks,
    rejectedAcks,
    recallsOpened,
    recallsClosed,
    turnaround,
    byUnit,
    rejectedLoads,
    timelinessRaw,
  ] = await Promise.all([
    prisma.reprocessingCase.count({ where: { facilityId, receivedAt: inPeriod } }),
    prisma.package.count({ where: { facilityId, caseId: { not: null }, createdAt: inPeriod } }),
    prisma.load.count({ where: { facilityId, releasedAt: inPeriod } }),
    prisma.handoverLine.count({ where: { handover: { facilityId, dispatchedAt: inPeriod } } }),
    prisma.cleaningRun.count({ where: { case: { facilityId }, occurredAt: inPeriod } }),
    prisma.cleaningRun.count({ where: { case: { facilityId }, occurredAt: inPeriod, outcome: 'FAIL' } }),
    prisma.inspection.count({ where: { case: { facilityId }, occurredAt: inPeriod } }),
    prisma.inspection.count({ where: { case: { facilityId }, occurredAt: inPeriod, outcome: 'FAIL' } }),
    prisma.handoverLine.count({ where: { handover: { facilityId }, ackAt: inPeriod } }),
    prisma.handoverLine.count({ where: { handover: { facilityId }, ackAt: inPeriod, outcome: 'REJECTED' } }),
    prisma.recall.count({ where: { facilityId, openedAt: inPeriod } }),
    prisma.recall.count({ where: { facilityId, closedAt: inPeriod } }),
    turnaroundRows(facilityId, period),
    prisma.reprocessingCase.groupBy({ by: ['originUnitId'], where: { facilityId, receivedAt: inPeriod }, _count: { _all: true } }),
    prisma.qualityDecision.count({ where: { load: { facilityId }, decidedAt: inPeriod, decision: 'REJECT' } }),
    requestTimelinessData(facilityId, period, now),
  ]);
  const units = await prisma.unit.findMany({ where: { id: { in: byUnit.map((row) => row.originUnitId) } } });
  const hours = turnaround.map((row) => row.hours).sort((a, b) => a - b);
  return {
    volume: { received, packed, released, dispatched, recallsOpened, recallsClosed, rejectedLoads },
    turnaround: { n: hours.length, median: percentile(hours, 50), p90: percentile(hours, 90) },
    cleaningFail: { numerator: cleaningFail, denominator: cleaning } satisfies Ratio,
    inspectionFail: { numerator: inspectionFail, denominator: inspections } satisfies Ratio,
    unitRejected: { numerator: rejectedAcks, denominator: acks } satisfies Ratio,
    timeliness: summarizeTimeliness(timelinessRaw.rows, timelinessRaw.cancelled),
    byUnit: byUnit
      .map((row) => ({ unit: units.find((unit) => unit.id === row.originUnitId)?.code ?? '-', count: row._count._all }))
      .sort((a, b) => b.count - a.count),
  };
}

/** Tren bulanan untuk metrik laporan yang ada, dengan pembilang dan penyebut per bulan di zona fasilitas. */
export async function getReportTrend(actor: Actor, period: Period): Promise<ReportTrend> {
  requireCapability(actor, 'report:read');
  const facilityId = actor.facilityId;
  const buckets = resolveMonthlyBuckets(actor.timeZone, period);
  const inPeriod = { gte: period.start, lt: period.end };

  const [cases, packages, loads, rejectedDecisions, dispatches, cleanings, inspections, acks, recalls, turnaround] = await Promise.all([
    prisma.reprocessingCase.findMany({ where: { facilityId, receivedAt: inPeriod }, select: { receivedAt: true } }),
    prisma.package.findMany({ where: { facilityId, caseId: { not: null }, createdAt: inPeriod }, select: { createdAt: true } }),
    prisma.load.findMany({ where: { facilityId, releasedAt: inPeriod }, select: { releasedAt: true } }),
    prisma.qualityDecision.findMany({
      where: { load: { facilityId }, decidedAt: inPeriod, decision: 'REJECT' },
      select: { decidedAt: true },
    }),
    prisma.handoverLine.findMany({
      where: { handover: { facilityId, dispatchedAt: inPeriod } },
      select: { handover: { select: { dispatchedAt: true } } },
    }),
    prisma.cleaningRun.findMany({ where: { case: { facilityId }, occurredAt: inPeriod }, select: { occurredAt: true, outcome: true } }),
    prisma.inspection.findMany({ where: { case: { facilityId }, occurredAt: inPeriod }, select: { occurredAt: true, outcome: true } }),
    prisma.handoverLine.findMany({ where: { handover: { facilityId }, ackAt: inPeriod }, select: { ackAt: true, outcome: true } }),
    prisma.recall.findMany({
      where: { facilityId, OR: [{ openedAt: inPeriod }, { closedAt: inPeriod }] },
      select: { openedAt: true, closedAt: true },
    }),
    turnaroundRows(facilityId, period),
  ]);

  const points: TrendPoint[] = buckets.map((bucket) => ({
    ...bucket,
    volume: { received: 0, packed: 0, released: 0, rejectedLoads: 0, dispatched: 0, recallsOpened: 0, recallsClosed: 0 },
    turnaround: { n: 0, median: null, p90: null },
    cleaningFail: { numerator: 0, denominator: 0 },
    inspectionFail: { numerator: 0, denominator: 0 },
    unitRejected: { numerator: 0, denominator: 0 },
  }));
  const turnaroundHoursByIndex = buckets.map(() => [] as number[]);

  function bucketIndex(date: Date | null): number {
    if (!date) return -1;
    const ms = date.getTime();
    return points.findIndex((point) => ms >= point.start.getTime() && ms < point.end.getTime());
  }

  for (const row of cases) {
    const idx = bucketIndex(row.receivedAt);
    if (idx >= 0) points[idx]!.volume.received += 1;
  }
  for (const row of packages) {
    const idx = bucketIndex(row.createdAt);
    if (idx >= 0) points[idx]!.volume.packed += 1;
  }
  for (const row of loads) {
    const idx = bucketIndex(row.releasedAt);
    if (idx >= 0) points[idx]!.volume.released += 1;
  }
  for (const row of rejectedDecisions) {
    const idx = bucketIndex(row.decidedAt);
    if (idx >= 0) points[idx]!.volume.rejectedLoads += 1;
  }
  for (const row of dispatches) {
    const idx = bucketIndex(row.handover.dispatchedAt);
    if (idx >= 0) points[idx]!.volume.dispatched += 1;
  }
  for (const row of cleanings) {
    const idx = bucketIndex(row.occurredAt);
    if (idx >= 0) {
      points[idx]!.cleaningFail.denominator += 1;
      if (row.outcome === 'FAIL') points[idx]!.cleaningFail.numerator += 1;
    }
  }
  for (const row of inspections) {
    const idx = bucketIndex(row.occurredAt);
    if (idx >= 0) {
      points[idx]!.inspectionFail.denominator += 1;
      if (row.outcome === 'FAIL') points[idx]!.inspectionFail.numerator += 1;
    }
  }
  for (const row of acks) {
    const idx = bucketIndex(row.ackAt);
    if (idx >= 0) {
      points[idx]!.unitRejected.denominator += 1;
      if (row.outcome === 'REJECTED') points[idx]!.unitRejected.numerator += 1;
    }
  }
  for (const row of recalls) {
    const openIdx = bucketIndex(row.openedAt);
    if (openIdx >= 0) points[openIdx]!.volume.recallsOpened += 1;
    const closeIdx = bucketIndex(row.closedAt);
    if (closeIdx >= 0) points[closeIdx]!.volume.recallsClosed += 1;
  }
  for (const row of turnaround) {
    const idx = bucketIndex(row.releasedAt);
    if (idx >= 0) turnaroundHoursByIndex[idx]!.push(row.hours);
  }

  for (let idx = 0; idx < points.length; idx++) {
    const sorted = turnaroundHoursByIndex[idx]!.sort((a, b) => a - b);
    points[idx]!.turnaround = { n: sorted.length, median: percentile(sorted, 50), p90: percentile(sorted, 90) };
  }

  return { timeZone: actor.timeZone, period, points };
}

// ---------- Ekspor CSV ----------

export const EXPORT_KINDS = ['turnaround', 'nonconformity', 'timeliness', 'trend', 'losses', 'audit'] as const;
export type ExportKind = (typeof EXPORT_KINDS)[number];

/**
 * Sel CSV aman untuk Excel: sel yang diawali = + - @ diberi tanda kutip tunggal
 * supaya tidak dijalankan sebagai rumus (CSV/formula injection).
 */
export function csvCell(value: unknown): string {
  let text = value === null || value === undefined ? '' : value instanceof Date ? value.toISOString() : String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\n\r;]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function toCsv(header: string[], rows: unknown[][]): string {
  // BOM supaya Excel membaca UTF-8 dengan benar.
  return `﻿${[header, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n')}\r\n`;
}

function ratioPercentText(ratio: Ratio): string {
  return ratio.denominator > 0 ? `${((ratio.numerator / ratio.denominator) * 100).toFixed(1)}%` : 'Tidak ada data';
}

export async function buildExport(
  actor: Actor,
  kind: ExportKind,
  period: Period,
  filter: { code?: string } = {},
): Promise<{ filename: string; csv: string; rows: number }> {
  const facilityId = actor.facilityId;
  const inPeriod = { gte: period.start, lt: period.end };
  let header: string[];
  let rows: unknown[][];

  if (kind === 'turnaround') {
    requireCapability(actor, 'report:read');
    const data = await turnaroundRows(facilityId, period);
    header = ['paket', 'set', 'unit_asal', 'kasus', 'batch', 'diterima_utc', 'dilepas_utc', 'jam_terima_ke_lepas'];
    rows = data.map((row) => [
      row.packageCode,
      row.setName,
      row.unit,
      row.caseCode,
      row.loadCode,
      row.receivedAt,
      row.releasedAt,
      row.hours.toFixed(2),
    ]);
  } else if (kind === 'nonconformity') {
    requireCapability(actor, 'report:read');
    const [runs, inspections] = await Promise.all([
      prisma.cleaningRun.findMany({
        where: { case: { facilityId }, occurredAt: inPeriod, outcome: 'FAIL' },
        include: { case: { include: { tray: true } } },
      }),
      prisma.inspection.findMany({
        where: { case: { facilityId }, occurredAt: inPeriod, outcome: 'FAIL' },
        include: { case: { include: { tray: true } }, lines: true },
      }),
    ]);
    header = ['waktu_utc', 'jenis', 'kasus', 'tray', 'rincian'];
    rows = [
      ...runs.map((run) => [
        run.occurredAt,
        'Dekontaminasi gagal',
        run.case.code,
        run.case.tray.code,
        `Percobaan ${run.attempt}: ${run.note ?? ''}`,
      ]),
      ...inspections.map((item) => [
        item.occurredAt,
        'Inspeksi gagal',
        item.case.code,
        item.case.tray.code,
        item.lines
          .filter((line) => line.condition !== 'OK' || line.actual !== line.expected)
          .map((line) => `${line.name} ${line.actual}/${line.expected} ${line.condition} ${line.note ?? ''}`)
          .join('; '),
      ]),
    ].sort((a, b) => (a[0] as Date).getTime() - (b[0] as Date).getTime());
  } else if (kind === 'timeliness') {
    requireCapability(actor, 'report:read');
    const { rows: data } = await requestTimelinessData(facilityId, period, new Date());
    header = [
      'permintaan',
      'unit',
      'set',
      'jumlah_diminta',
      'jumlah_terkirim',
      'prioritas',
      'dibutuhkan_utc',
      'selesai_kirim_utc',
      'status_permintaan',
      'ketepatan',
    ];
    rows = data.map((row) => {
      const timelinessLabel =
        row.outcome === 'ON_TIME'
          ? 'Tepat waktu'
          : row.outcome === 'PENDING'
            ? 'Menunggu (belum jatuh tempo)'
            : row.status === 'PARTIAL'
              ? 'Terlambat (terpenuhi sebagian)'
              : row.status === 'OPEN'
                ? 'Terlambat (belum terpenuhi)'
                : 'Terlambat';
      return [
        row.requestCode,
        row.unit,
        row.setName,
        row.quantity,
        row.fulfilled,
        row.priority,
        row.neededBy,
        row.fulfilledAt ?? '',
        row.status,
        timelinessLabel,
      ];
    });
  } else if (kind === 'trend') {
    const trend = await getReportTrend(actor, period);
    header = [
      'bulan',
      'dari_tanggal',
      'sampai_tanggal',
      'tray_diterima',
      'paket_dibuat',
      'batch_dilepas',
      'batch_ditolak',
      'paket_dikirim',
      'recall_dibuka',
      'recall_ditutup',
      'waktu_putar_n',
      'waktu_putar_median_jam',
      'waktu_putar_p90_jam',
      'dekontaminasi_gagal',
      'dekontaminasi_total',
      'dekontaminasi_rasio',
      'inspeksi_gagal',
      'inspeksi_total',
      'inspeksi_rasio',
      'paket_ditolak_unit',
      'konfirmasi_unit_total',
      'paket_ditolak_unit_rasio',
    ];
    rows = trend.points.map((point) => [
      point.month,
      point.from,
      point.to,
      point.volume.received,
      point.volume.packed,
      point.volume.released,
      point.volume.rejectedLoads,
      point.volume.dispatched,
      point.volume.recallsOpened,
      point.volume.recallsClosed,
      point.turnaround.n,
      point.turnaround.median === null ? 'Tidak ada data' : point.turnaround.median.toFixed(2),
      point.turnaround.p90 === null ? 'Tidak ada data' : point.turnaround.p90.toFixed(2),
      point.cleaningFail.numerator,
      point.cleaningFail.denominator,
      ratioPercentText(point.cleaningFail),
      point.inspectionFail.numerator,
      point.inspectionFail.denominator,
      ratioPercentText(point.inspectionFail),
      point.unitRejected.numerator,
      point.unitRejected.denominator,
      ratioPercentText(point.unitRejected),
    ]);
  } else if (kind === 'losses') {
    // Daftar kebutuhan pengadaan: semua kekurangan yang belum selesai, ditambah yang
    // dilaporkan dalam periode (termasuk yang sudah diganti atau ditemukan).
    requireCapability(actor, 'loss:read');
    const losses = await prisma.instrumentLoss.findMany({
      where: { facilityId, OR: [{ status: { in: ['REPORTED', 'REQUESTED'] } }, { reportedAt: inPeriod }] },
      include: { setTemplate: true, tray: true, unit: true, case: true },
      orderBy: [{ reportedAt: 'asc' }, { code: 'asc' }],
    });
    header = [
      'kode',
      'dilaporkan_utc',
      'set',
      'komponen',
      'jumlah',
      'jenis',
      'tray',
      'unit',
      'kasus',
      'sumber_laporan',
      'catatan',
      'status',
      'rujukan_pengadaan',
      'penyelesaian',
    ];
    rows = losses.map((item) => [
      item.code,
      item.reportedAt,
      item.setTemplate.name,
      item.name,
      item.quantity,
      LOSS_KIND[item.kind],
      item.tray.code,
      item.unit.code,
      item.case.code,
      LOSS_ORIGIN[item.origin],
      item.note,
      LOSS_STATUS[item.status].label,
      item.requestRef ?? '',
      item.resolutionNote ?? '',
    ]);
  } else {
    requireCapability(actor, 'audit:read');
    const events = await prisma.auditEvent.findMany({
      where: { facilityId, occurredAt: inPeriod, ...(filter.code ? { related: { contains: ` ${filter.code} ` } } : {}) },
      orderBy: [{ seq: 'asc' }, { occurredAt: 'asc' }, { id: 'asc' }],
      take: 50_000,
    });
    // Baris sebelum rantai diurutkan kronologis di awal, lalu baris berantai berurutan menurut seq.
    events.sort((a, b) => {
      const aChained = a.hash !== null && a.seq !== null;
      const bChained = b.hash !== null && b.seq !== null;
      if (aChained !== bChained) return aChained ? 1 : -1;
      if (aChained && bChained) return a.seq! - b.seq!;
      return a.occurredAt.getTime() - b.occurredAt.getTime() || a.id.localeCompare(b.id);
    });
    header = [
      'waktu_utc',
      'kejadian',
      'kode',
      'pelaku',
      'peran',
      'keterangan',
      'status_rantai',
      'seq',
      'prev_hash',
      'hash',
      'facility_id',
      'actor_id',
      'entity_type',
      'related',
    ];
    rows = events.map((event) => [
      event.occurredAt,
      event.action,
      event.entityCode,
      event.actorName,
      event.actorRole,
      event.detail ?? '',
      event.hash !== null && event.seq !== null ? 'berantai' : 'sebelum rantai',
      event.seq ?? '',
      event.prevHash ?? '',
      event.hash ?? '',
      event.facilityId,
      event.actorId,
      event.entityType,
      event.related,
    ]);
  }

  // Ekspor data keluar dari aplikasi: dicatat siapa, apa, periode dan jumlah baris.
  await prisma.$transaction((tx) =>
    writeAuditEvent(tx, {
      facilityId,
      actorId: actor.id,
      actorName: actor.name,
      actorRole: actor.roleLabel,
      action: 'Data diekspor',
      entityType: 'EXPORT',
      entityCode: kind,
      related: ` ${kind} `,
      detail: `Periode ${period.from} sampai ${period.to}${filter.code ? `, kode ${filter.code}` : ''}, ${rows.length} baris.`,
    }),
  );
  return { filename: `cssd-${kind}-${period.from}-${period.to}.csv`, csv: toCsv(header, rows), rows: rows.length };
}

export async function getAuditPage(actor: Actor, period: Period, filter: { code?: string; actor?: string; page: number }) {
  requireCapability(actor, 'audit:read');
  const where = {
    facilityId: actor.facilityId,
    occurredAt: { gte: period.start, lt: period.end },
    ...(filter.code ? { related: { contains: ` ${filter.code} ` } } : {}),
    ...(filter.actor ? { actorName: { contains: filter.actor } } : {}),
  };
  const pageSize = 50;
  const [events, total] = await Promise.all([
    prisma.auditEvent.findMany({ where, orderBy: { occurredAt: 'desc' }, skip: (filter.page - 1) * pageSize, take: pageSize }),
    prisma.auditEvent.count({ where }),
  ]);
  return { events, total, pageSize };
}
