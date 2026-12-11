// Query baca untuk halaman alur kerja. Semuanya dibatasi fasilitas pelaku.
import type { Prisma } from '@/generated/prisma/client';
import type { DeviceStatus, StepOutcome } from '@/generated/prisma/enums';
import { prisma } from './db';
import type { Actor } from './identity';
import { facilityDayStart, facilityDaysCutoff, toFacilityLocal } from './time';
import { availableWhere, currentRecipe, expectedComponents } from './workflow';

export async function getReceivingData(actor: Actor) {
  const facilityId = actor.facilityId;
  const [units, cases, recentPackages, lastLot, pendingManifestLines] = await Promise.all([
    prisma.unit.findMany({ where: { facilityId, active: true }, orderBy: { code: 'asc' } }),
    prisma.reprocessingCase.findMany({
      where: { facilityId, status: { not: 'PACKAGED' } },
      include: {
        tray: { include: { setTemplate: true } },
        // Checklist inspeksi memakai versi resep kasus, bukan isi set terbaru.
        recipe: { include: { components: { orderBy: { sortOrder: 'asc' } } } },
        originUnit: true,
        cleaningRuns: { orderBy: { attempt: 'desc' } },
        inspections: { orderBy: { occurredAt: 'desc' } },
        // Kekurangan yang menahan tray (status INCOMPLETE).
        losses: { where: { status: { in: ['REPORTED', 'REQUESTED'] } }, orderBy: { code: 'asc' } },
      },
      orderBy: { receivedAt: 'asc' },
    }),
    prisma.package.findMany({
      where: { facilityId, caseId: { not: null }, loadId: null, position: 'CSSD' },
      include: { setTemplate: true, tray: true },
      orderBy: { createdAt: 'desc' },
      take: 20,
    }),
    // Lot kemasan jarang berganti: lot terakhir dipakai sebagai isian awal, tetap bisa diubah.
    prisma.package.findFirst({
      where: { facilityId, materialLot: { not: null } },
      orderBy: { createdAt: 'desc' },
      select: { materialLot: true },
    }),
    prisma.returnManifestLine.count({ where: { outcome: 'PENDING', manifest: { facilityId, status: 'OPEN' } } }),
  ]);
  return { units, cases, recentPackages, lastLot: lastLot?.materialLot ?? '', pendingManifestLines };
}

export type BowieDickTodayStatus = StepOutcome | 'MISSING';

export interface DeviceBowieDickStatus {
  deviceId: string;
  deviceCode: string;
  deviceName: string;
  deviceStatus: DeviceStatus;
  todayStatus: BowieDickTodayStatus;
  latestToday: {
    id: string;
    outcome: StepOutcome;
    occurredAt: Date;
    recordedAt: Date;
    backdateReason: string | null;
    note: string | null;
    recordedByName: string;
  } | null;
}

export interface BowieDickHistoryItem {
  id: string;
  deviceId: string;
  deviceCode: string;
  deviceName: string;
  outcome: StepOutcome;
  occurredAt: Date;
  recordedAt: Date;
  backdateReason: string | null;
  note: string | null;
  recordedByName: string;
}

export interface BowieDickData {
  today: string;
  devices: DeviceBowieDickStatus[];
  history: BowieDickHistoryItem[];
}

/**
 * Status uji Bowie-Dick hari ini (zona fasilitas) untuk setiap mesin uap aktif bertanda wajib,
 * beserta riwayat uji terbaru di fasilitas pelaku. Memakai batas hari yang sama dengan gerbang siklus.
 */
export async function getBowieDickData(actor: Actor, now = new Date(), historyLimit = 20): Promise<BowieDickData> {
  const facilityId = actor.facilityId;
  const today = toFacilityLocal(now, actor.timeZone).slice(0, 10);
  const dayStart = facilityDayStart(today, actor.timeZone);
  const [requiredDevices, todayTests, recentTests] = await Promise.all([
    prisma.device.findMany({
      where: { facilityId, active: true, method: 'STEAM', requiresBowieDick: true },
      orderBy: { code: 'asc' },
    }),
    prisma.bowieDickTest.findMany({
      where: { facilityId, occurredAt: { gte: dayStart, lte: now } },
      orderBy: [{ occurredAt: 'desc' }, { recordedAt: 'desc' }],
    }),
    prisma.bowieDickTest.findMany({
      where: { facilityId },
      include: { device: { select: { code: true, name: true } } },
      orderBy: [{ occurredAt: 'desc' }, { recordedAt: 'desc' }],
      take: historyLimit,
    }),
  ]);

  const actorIds = [...new Set([...todayTests, ...recentTests].map((item) => item.recordedBy))];
  const users =
    actorIds.length > 0
      ? await prisma.user.findMany({ where: { facilityId, id: { in: actorIds } }, select: { id: true, name: true } })
      : [];
  const nameOf = new Map(users.map((user) => [user.id, user.name]));

  const devices: DeviceBowieDickStatus[] = requiredDevices.map((device) => {
    const latest = todayTests.find((item) => item.deviceId === device.id) ?? null;
    return {
      deviceId: device.id,
      deviceCode: device.code,
      deviceName: device.name,
      deviceStatus: device.status,
      todayStatus: latest ? latest.outcome : 'MISSING',
      latestToday: latest
        ? {
            id: latest.id,
            outcome: latest.outcome,
            occurredAt: latest.occurredAt,
            recordedAt: latest.recordedAt,
            backdateReason: latest.backdateReason,
            note: latest.note,
            recordedByName: nameOf.get(latest.recordedBy) ?? 'Petugas',
          }
        : null,
    };
  });

  const history: BowieDickHistoryItem[] = recentTests.map((item) => ({
    id: item.id,
    deviceId: item.deviceId,
    deviceCode: item.device.code,
    deviceName: item.device.name,
    outcome: item.outcome,
    occurredAt: item.occurredAt,
    recordedAt: item.recordedAt,
    backdateReason: item.backdateReason,
    note: item.note,
    recordedByName: nameOf.get(item.recordedBy) ?? 'Petugas',
  }));

  return { today, devices, history };
}

export async function getBatchesData(actor: Actor, now = new Date()) {
  const facilityId = actor.facilityId;
  const [devices, readyPackages, activeLoads, bowieDick] = await Promise.all([
    prisma.device.findMany({ where: { facilityId }, orderBy: { code: 'asc' } }),
    prisma.package.findMany({
      where: { facilityId, loadId: null, position: 'CSSD', qualityStatus: 'PENDING', blocked: false },
      include: { setTemplate: true, tray: true },
      orderBy: { code: 'asc' },
    }),
    prisma.load.findMany({
      where: { facilityId, processStatus: { in: ['LOADED', 'RUNNING', 'CYCLE_COMPLETED'] }, qualityStatus: { in: ['PENDING', 'HOLD'] } },
      include: { setTemplate: true, device: true },
      orderBy: { code: 'desc' },
    }),
    getBowieDickData(actor, now),
  ]);
  return { devices, readyPackages, activeLoads, bowieDick };
}

export async function getBatchActivity(actor: Actor, loadCode: string) {
  const load = await prisma.load.findUnique({
    where: { facilityId_code: { facilityId: actor.facilityId, code: loadCode } },
    include: {
      device: true,
      decisions: { orderBy: { decidedAt: 'desc' } },
      recalls: { orderBy: { openedAt: 'desc' } },
    },
  });
  if (!load) return null;
  const audit = await prisma.auditEvent.findMany({
    where: { facilityId: actor.facilityId, related: { contains: ` ${loadCode} ` } },
    orderBy: { occurredAt: 'desc' },
    take: 50,
  });
  return { load, audit };
}

const STOCK_PACKAGE_INCLUDE = {
  setTemplate: true,
  location: true,
  load: true,
  destinationUnit: true,
  reservedRequest: { include: { unit: true } },
} as const;

/** Paket tersedia yang akan kedaluwarsa dalam `warningDays` hari kalender zona fasilitas (belum kedaluwarsa). */
function expiringSoonWhere(facilityId: string, timeZone: string, warningDays: number, now: Date): Prisma.PackageWhereInput {
  const { OR: _ignored, ...base } = availableWhere(facilityId, now);
  return {
    ...base,
    expiresAt: { gt: now, lt: facilityDaysCutoff(now, warningDays, timeZone) },
  };
}

/** Paket tersedia yang segera kedaluwarsa sesuai ambang Master, terurut FEFO (paling cepat kedaluwarsa di atas). */
export async function getExpiringSoonPackages(actor: Actor, now = new Date()) {
  const facility = await prisma.facility.findUniqueOrThrow({
    where: { id: actor.facilityId },
    select: { expiryWarningDays: true },
  });
  if (facility.expiryWarningDays === null) {
    return { thresholdDays: null as number | null, packages: [], asOf: now };
  }
  const packages = await prisma.package.findMany({
    where: expiringSoonWhere(actor.facilityId, actor.timeZone, facility.expiryWarningDays, now),
    include: STOCK_PACKAGE_INCLUDE,
    orderBy: [{ expiresAt: 'asc' }, { code: 'asc' }],
  });
  return { thresholdDays: facility.expiryWarningDays, packages, asOf: now };
}

/** Ringkasan jumlah paket tersedia yang segera kedaluwarsa, untuk dasbor supervisor. */
export async function getExpiringSoonSummary(actor: Actor, now = new Date()) {
  const facility = await prisma.facility.findUniqueOrThrow({
    where: { id: actor.facilityId },
    select: { expiryWarningDays: true },
  });
  if (facility.expiryWarningDays === null) {
    return { thresholdDays: null as number | null, count: 0 };
  }
  const count = await prisma.package.count({
    where: expiringSoonWhere(actor.facilityId, actor.timeZone, facility.expiryWarningDays, now),
  });
  return { thresholdDays: facility.expiryWarningDays, count };
}

export async function getStockData(actor: Actor, now = new Date()) {
  const facilityId = actor.facilityId;
  const include = STOCK_PACKAGE_INCLUDE;
  const [facility, available, reserved, expired, held, returned, locations] = await Promise.all([
    prisma.facility.findUniqueOrThrow({ where: { id: facilityId }, select: { expiryWarningDays: true } }),
    prisma.package.findMany({
      where: availableWhere(facilityId, now),
      include,
      orderBy: [{ expiresAt: 'asc' }, { code: 'asc' }],
    }),
    prisma.package.findMany({
      where: { facilityId, position: 'AVAILABLE', reservedRequestId: { not: null } },
      include,
      orderBy: [{ reservedAt: 'asc' }, { code: 'asc' }],
    }),
    prisma.package.findMany({
      where: { facilityId, position: 'AVAILABLE', expiresAt: { lte: now } },
      include,
      orderBy: { expiresAt: 'asc' },
    }),
    prisma.package.findMany({
      where: {
        facilityId,
        OR: [{ blocked: true }, { qualityStatus: 'HOLD' }],
        position: { in: ['CSSD', 'AVAILABLE', 'DISPATCHED', 'RETURNED'] },
      },
      include,
      orderBy: { code: 'asc' },
    }),
    prisma.package.findMany({
      where: { facilityId, position: 'RETURNED', caseId: { not: null } },
      include,
      orderBy: { code: 'asc' },
      take: 50,
    }),
    prisma.location.findMany({ where: { facilityId, active: true }, orderBy: { code: 'asc' } }),
  ]);
  const expiryWarningDays = facility.expiryWarningDays;
  const cutoffMs = expiryWarningDays !== null ? facilityDaysCutoff(now, expiryWarningDays, actor.timeZone).getTime() : null;
  const expiringSoon =
    cutoffMs !== null
      ? available.filter(
          (item) => item.expiresAt !== null && item.expiresAt.getTime() > now.getTime() && item.expiresAt.getTime() < cutoffMs,
        )
      : [];
  return { available, expiringSoon, reserved, expired, held, returned, locations, expiryWarningDays, asOf: now.getTime() };
}

export async function getDistributionData(actor: Actor) {
  const facilityId = actor.facilityId;
  // Petugas unit hanya melihat serah terima untuk unitnya sendiri.
  const scope = actor.unitId ? { destinationUnitId: actor.unitId } : {};
  const [units, available, reserved, handovers, requests] = await Promise.all([
    prisma.unit.findMany({ where: { facilityId, active: true }, orderBy: { code: 'asc' } }),
    prisma.package.findMany({
      where: availableWhere(facilityId),
      include: { setTemplate: true, location: true, load: true },
      orderBy: [{ expiresAt: 'asc' }, { code: 'asc' }],
    }),
    prisma.package.findMany({
      where: { facilityId, position: 'AVAILABLE', reservedRequestId: { not: null } },
      include: { setTemplate: true, location: true, load: true, reservedRequest: { include: { unit: true } } },
      orderBy: [{ reservedAt: 'asc' }, { code: 'asc' }],
    }),
    prisma.handover.findMany({
      where: { facilityId, ...scope },
      include: { destinationUnit: true, request: true, lines: { include: { package: { include: { setTemplate: true } } } } },
      orderBy: { dispatchedAt: 'desc' },
      take: 30,
    }),
    prisma.unitRequest.findMany({
      where: { facilityId, status: { in: ['OPEN', 'PARTIAL'] } },
      include: { unit: true, setTemplate: true },
      orderBy: [{ priority: 'desc' }, { neededBy: 'asc' }],
    }),
  ]);
  return { units, available, reserved, handovers, requests };
}

export async function getRequestsData(actor: Actor) {
  const facilityId = actor.facilityId;
  // Petugas unit hanya melihat permintaan unitnya.
  const scope = actor.unitId ? { unitId: actor.unitId } : {};
  const [requests, sets] = await Promise.all([
    prisma.unitRequest.findMany({
      where: { facilityId, ...scope },
      include: { unit: true, setTemplate: true, _count: { select: { reservations: true } } },
      orderBy: [{ status: 'asc' }, { priority: 'desc' }, { neededBy: 'asc' }],
      take: 100,
    }),
    prisma.setTemplate.findMany({ where: { facilityId, active: true }, orderBy: { name: 'asc' } }),
  ]);
  return { requests, sets };
}

// ---------- Manifest retur ----------

const recipeComponents = { include: { components: { orderBy: { sortOrder: 'asc' } } } } as const;

/**
 * Layar unit: manifest milik unit pelaku dan tray yang bisa dinyatakan kembali, yaitu
 * tray yang tercatat berada di unit ini, tidak sedang diproses CSSD, tidak tercantum di
 * manifest terbuka, dan bukan paket yang belum diterima unit. Aturan yang sama diperiksa
 * ulang oleh `createReturnManifest`; daftar ini hanya membantu memilih.
 */
export async function getUnitManifestsData(actor: Actor) {
  const unitId = actor.unitId;
  if (!unitId) return { manifests: [], trays: [] };
  const facilityId = actor.facilityId;
  const [manifests, candidates] = await Promise.all([
    prisma.returnManifest.findMany({
      where: { facilityId, originUnitId: unitId },
      include: {
        lines: {
          include: { tray: true, case: true, components: true },
          orderBy: { tray: { code: 'asc' } },
        },
      },
      // Status tersimpan sebagai teks: OPEN > COMPLETED, jadi urutan menurun menaruh manifest terbuka di atas.
      orderBy: [{ status: 'desc' }, { createdAt: 'desc' }],
      take: 50,
    }),
    prisma.tray.findMany({
      where: {
        facilityId,
        active: true,
        cases: { none: { status: { not: 'PACKAGED' } } },
        manifestLines: { none: { outcome: 'PENDING', manifest: { status: 'OPEN' } } },
        packages: { none: { qualityStatus: { not: 'REJECTED' }, position: { in: ['CSSD', 'AVAILABLE', 'DISPATCHED'] } } },
      },
      include: {
        setTemplate: { include: { recipes: currentRecipe } },
        packages: { where: { position: { in: ['RECEIVED', 'USED'] } }, orderBy: { createdAt: 'desc' }, take: 1 },
      },
      orderBy: { code: 'asc' },
    }),
  ]);
  const trays = candidates
    .filter((tray) => (tray.packages[0]?.destinationUnitId ?? tray.homeUnitId) === unitId)
    // Jumlah komponen menurut isi set yang berlaku: isian awal manifest unit.
    .map(({ packages: _packages, ...tray }) => ({
      ...tray,
      expectedCount: expectedComponents(tray.setTemplate.recipes[0]?.components ?? []),
    }));
  return { manifests, trays };
}

/** Layar penerimaan: manifest yang masih menunggu, terlama lebih dulu. Petugas unit hanya melihat miliknya. */
export async function getOpenManifests(actor: Actor) {
  const scope = actor.unitId ? { originUnitId: actor.unitId } : {};
  return prisma.returnManifest.findMany({
    where: { facilityId: actor.facilityId, status: 'OPEN', ...scope },
    include: {
      originUnit: true,
      // Komponen yang dinyatakan kurang oleh unit, supaya penerimaan tahu sejak awal.
      lines: { include: { tray: true, components: true }, orderBy: { tray: { code: 'asc' } } },
    },
    orderBy: { createdAt: 'asc' },
  });
}

/**
 * Rincian satu manifest. Isi resep tiap baris: resep kasus untuk tray yang sudah diterima,
 * atau resep set yang berlaku sekarang untuk tray yang belum (itu yang diikat saat diterima).
 */
export async function getManifest(actor: Actor, code: string) {
  const manifest = await prisma.returnManifest.findUnique({
    where: { facilityId_code: { facilityId: actor.facilityId, code } },
    include: {
      originUnit: true,
      lines: {
        include: {
          tray: { include: { setTemplate: { include: { recipes: currentRecipe } } } },
          case: { include: { recipe: recipeComponents } },
          components: true,
        },
        orderBy: { tray: { code: 'asc' } },
      },
    },
  });
  if (!manifest || (actor.unitId && manifest.originUnitId !== actor.unitId)) return null;
  return {
    ...manifest,
    lines: manifest.lines.map((line) => {
      const recipe = line.case?.recipe ?? line.tray.setTemplate.recipes[0] ?? null;
      const expectedCount = recipe ? recipe.components.reduce((sum, item) => sum + item.quantity, 0) : null;
      return { ...line, recipe, expectedCount };
    }),
  };
}

export async function getRecalls(actor: Actor) {
  return prisma.recall.findMany({
    where: { facilityId: actor.facilityId },
    include: { load: true, items: true },
    orderBy: { openedAt: 'desc' },
  });
}

export async function getRecall(actor: Actor, code: string) {
  return prisma.recall.findUnique({
    where: { facilityId_code: { facilityId: actor.facilityId, code } },
    include: {
      load: true,
      items: { include: { package: { include: { destinationUnit: true, setTemplate: true } } }, orderBy: { package: { code: 'asc' } } },
    },
  });
}

const UNIT_RECALL_POSITIONS = ['DISPATCHED', 'RECEIVED', 'USED'] as const;

/** Daftar recall terbuka yang hanya memuat paket milik unit pelaku. */
export async function getUnitOpenRecalls(actor: Actor) {
  if (!actor.unitId) return [];
  const itemScope = {
    positionAtOpen: { in: [...UNIT_RECALL_POSITIONS] },
    package: { destinationUnitId: actor.unitId },
  };
  return prisma.recall.findMany({
    where: {
      facilityId: actor.facilityId,
      status: 'OPEN',
      items: { some: itemScope },
    },
    include: {
      load: true,
      items: {
        where: itemScope,
        include: { package: { include: { setTemplate: true } } },
        orderBy: { package: { code: 'asc' } },
      },
    },
    orderBy: { openedAt: 'desc' },
  });
}

/** Jumlah item recall terbuka di unit pelaku yang belum dikonfirmasi unit. */
export async function getUnitPendingRecallCount(actor: Actor): Promise<number> {
  if (!actor.unitId) return 0;
  return prisma.recallItem.count({
    where: {
      recall: { facilityId: actor.facilityId, status: 'OPEN' },
      positionAtOpen: { in: [...UNIT_RECALL_POSITIONS] },
      package: { destinationUnitId: actor.unitId },
      unitAckStatus: null,
    },
  });
}

export async function getTrace(actor: Actor, code: string) {
  const facilityId = actor.facilityId;
  const key = { facilityId_code: { facilityId, code } };
  const [pack, load, tray, found, audit] = await Promise.all([
    prisma.package.findUnique({
      where: key,
      include: { load: true, setTemplate: true, tray: true, location: true, destinationUnit: true, case: true },
    }),
    prisma.load.findUnique({ where: key, include: { setTemplate: true, packages: true } }),
    prisma.tray.findUnique({
      where: key,
      include: {
        setTemplate: true,
        homeUnit: true,
        packages: { orderBy: { createdAt: 'desc' } },
        cases: { orderBy: { receivedAt: 'desc' } },
        losses: { include: { case: true }, orderBy: { reportedAt: 'desc' } },
      },
    }),
    prisma.reprocessingCase.findUnique({
      where: key,
      include: {
        tray: true,
        losses: { orderBy: { code: 'asc' } },
        // Riwayat per komponen: dinyatakan unit, lalu hasil setiap inspeksi.
        manifestLine: { include: { manifest: true, components: true } },
        inspections: { include: { lines: true }, orderBy: { occurredAt: 'desc' } },
      },
    }),
    prisma.auditEvent.findMany({
      where: { facilityId, related: { contains: ` ${code} ` } },
      orderBy: { occurredAt: 'desc' },
      take: 100,
    }),
  ]);
  return { pack, load, tray, found, audit };
}

// ---------- Kehilangan dan kerusakan instrumen ----------

export const OPEN_LOSS_STATUSES = ['REPORTED', 'REQUESTED'] as const;

/**
 * Daftar kekurangan instrumen. `open` hanya yang belum selesai (dilaporkan atau sudah
 * diajukan); selain itu semua, terbaru lebih dulu. Kebutuhan pengadaan dijumlahkan per
 * set dan komponen dari kekurangan yang belum selesai.
 */
export async function getLossesData(actor: Actor, filter: { open: boolean }) {
  const facilityId = actor.facilityId;
  const openWhere = { facilityId, status: { in: [...OPEN_LOSS_STATUSES] } };
  const [losses, openLosses] = await Promise.all([
    prisma.instrumentLoss.findMany({
      where: filter.open ? openWhere : { facilityId },
      include: { tray: true, setTemplate: true, unit: true, case: true },
      orderBy: [{ reportedAt: 'desc' }, { code: 'desc' }],
      take: 200,
    }),
    prisma.instrumentLoss.findMany({ where: openWhere, include: { setTemplate: true } }),
  ]);
  const needs = new Map<string, { setName: string; name: string; quantity: number; requested: number }>();
  for (const item of openLosses) {
    const key = `${item.setTemplateId}|${item.name}`;
    const row = needs.get(key) ?? { setName: item.setTemplate.name, name: item.name, quantity: 0, requested: 0 };
    row.quantity += item.quantity;
    if (item.status === 'REQUESTED') row.requested += item.quantity;
    needs.set(key, row);
  }
  const procurement = [...needs.values()].sort((a, b) => a.setName.localeCompare(b.setName) || a.name.localeCompare(b.name));
  return { losses, procurement, openCount: openLosses.length };
}

export async function getAdminData(actor: Actor) {
  const facilityId = actor.facilityId;
  const [devices, trays, units, sets] = await Promise.all([
    prisma.device.findMany({ where: { facilityId }, orderBy: { code: 'asc' } }),
    prisma.tray.findMany({ where: { facilityId }, include: { setTemplate: true, homeUnit: true }, orderBy: { code: 'desc' }, take: 40 }),
    prisma.unit.findMany({ where: { facilityId }, orderBy: { code: 'asc' } }),
    prisma.setTemplate.findMany({ where: { facilityId }, orderBy: { name: 'asc' } }),
  ]);
  return { devices, trays, units, sets };
}

export interface Attention {
  count: number;
  label: string;
  href: string;
}

export interface Task {
  count: number;
  label: string;
  href: string;
}

/**
 * Daftar pekerjaan peran ini di stasiunnya, urut sesuai alur kerja. Dipakai di
 * Antrean Kerja supaya setiap petugas langsung tahu apa yang menunggunya dan
 * di layar mana menyelesaikannya. Hanya hitungan dari database, tanpa angka contoh.
 */
export async function getMyTasks(actor: Actor): Promise<Task[]> {
  const facilityId = actor.facilityId;
  switch (actor.role) {
    case 'RECEIVING': {
      const [listed, received] = await Promise.all([
        prisma.returnManifestLine.count({ where: { outcome: 'PENDING', manifest: { facilityId, status: 'OPEN' } } }),
        prisma.reprocessingCase.count({ where: { facilityId, status: 'RECEIVED' } }),
      ]);
      return [
        { count: listed, label: 'tray kiriman unit menunggu diterima', href: '/cssd/manifests' },
        { count: received, label: 'tray menunggu dekontaminasi', href: '/cssd/receiving' },
      ];
    }
    case 'PACKING': {
      const [inspection, packing, unlabeled] = await Promise.all([
        prisma.reprocessingCase.count({ where: { facilityId, status: 'INSPECTION' } }),
        prisma.reprocessingCase.count({ where: { facilityId, status: 'PACKING' } }),
        prisma.package.count({ where: { facilityId, position: 'CSSD', loadId: null, printCount: 0, blocked: false } }),
      ]);
      return [
        { count: inspection, label: 'tray menunggu inspeksi', href: '/cssd/receiving' },
        { count: packing, label: 'tray siap dikemas', href: '/cssd/receiving' },
        { count: unlabeled, label: 'paket belum dicetak labelnya', href: '/cssd/receiving' },
      ];
    }
    case 'MACHINE': {
      const [ready, waiting, running, evidence] = await Promise.all([
        prisma.package.count({ where: { facilityId, loadId: null, position: 'CSSD', qualityStatus: 'PENDING', blocked: false } }),
        prisma.load.count({ where: { facilityId, queueStatus: 'WAITING_PROCESS' } }),
        prisma.load.count({ where: { facilityId, queueStatus: 'RUNNING' } }),
        prisma.load.count({ where: { facilityId, queueStatus: 'AWAITING_EVIDENCE' } }),
      ]);
      return [
        { count: ready, label: 'paket siap dimuat ke mesin', href: '/cssd/batches' },
        { count: waiting, label: 'batch menunggu siklus dimulai', href: '/cssd?tab=WAITING_PROCESS' },
        { count: running, label: 'batch sedang disterilkan', href: '/cssd?tab=STERILIZATION' },
        { count: evidence, label: 'batch menunggu hasil indikator', href: '/cssd?tab=VERIFICATION' },
      ];
    }
    case 'WAREHOUSE': {
      const now = new Date();
      const [requests, expired] = await Promise.all([
        prisma.unitRequest.count({ where: { facilityId, status: { in: ['OPEN', 'PARTIAL'] } } }),
        prisma.package.count({ where: { facilityId, position: 'AVAILABLE', expiresAt: { lte: now } } }),
      ]);
      return [
        { count: requests, label: 'permintaan unit menunggu dipenuhi', href: '/cssd/requests' },
        { count: expired, label: 'paket kedaluwarsa masih di rak', href: '/cssd/stock' },
      ];
    }
    case 'SUPERVISOR': {
      const [recalls, held, losses] = await Promise.all([
        prisma.recall.count({ where: { facilityId, status: 'OPEN' } }),
        prisma.load.count({ where: { facilityId, queueStatus: 'HELD' } }),
        prisma.instrumentLoss.count({ where: { facilityId, status: 'REPORTED' } }),
      ]);
      return [
        { count: recalls, label: 'recall terbuka', href: '/cssd/recalls' },
        { count: held, label: 'batch ditahan', href: '/cssd?tab=VERIFICATION' },
        { count: losses, label: 'instrumen hilang atau rusak belum ditindaklanjuti', href: '/cssd/losses' },
      ];
    }
    default:
      return [];
  }
}

/**
 * Pekerjaan yang menunggu peran ini, untuk penanda di kepala halaman. Selalu
 * menunjuk ke layar tempat pekerjaan itu diselesaikan.
 */
export async function getAttention(actor: Actor): Promise<Attention> {
  const facilityId = actor.facilityId;
  switch (actor.role) {
    case 'REVIEWER':
      return {
        count: await prisma.load.count({ where: { facilityId, queueStatus: { in: ['READY_FOR_REVIEW', 'HELD'] } } }),
        label: 'batch menunggu keputusan',
        href: '/cssd?tab=VERIFICATION',
      };
    case 'MACHINE':
      return {
        count: await prisma.package.count({
          where: { facilityId, loadId: null, position: 'CSSD', qualityStatus: 'PENDING', blocked: false },
        }),
        label: 'paket siap dimuat',
        href: '/cssd/batches',
      };
    case 'RECEIVING':
      return {
        count: await prisma.reprocessingCase.count({ where: { facilityId, status: 'RECEIVED' } }),
        label: 'tray menunggu dekontaminasi',
        href: '/cssd/receiving',
      };
    case 'PACKING':
      return {
        count: await prisma.reprocessingCase.count({ where: { facilityId, status: { in: ['INSPECTION', 'PACKING'] } } }),
        label: 'kasus menunggu inspeksi atau kemas',
        href: '/cssd/receiving',
      };
    case 'WAREHOUSE':
      return {
        count: await prisma.package.count({ where: { facilityId, position: 'AVAILABLE', qualityStatus: 'RELEASED', blocked: false } }),
        label: 'paket siap dikirim',
        href: '/cssd/distributions',
      };
    case 'UNIT': {
      const pendingRecalls = await getUnitPendingRecallCount(actor);
      if (pendingRecalls > 0) {
        return {
          count: pendingRecalls,
          label: 'paket recall belum dikonfirmasi',
          href: '/cssd/recalls',
        };
      }
      return {
        count: await prisma.handoverLine.count({
          where: { outcome: 'PENDING', handover: { facilityId, ...(actor.unitId ? { destinationUnitId: actor.unitId } : {}) } },
        }),
        label: 'paket menunggu konfirmasi',
        href: '/cssd/distributions',
      };
    }
    case 'SUPERVISOR':
      return {
        count: await prisma.recall.count({ where: { facilityId, status: 'OPEN' } }),
        label: 'recall terbuka',
        href: '/cssd/recalls',
      };
    case 'AUDITOR':
      return {
        count: await prisma.recall.count({ where: { facilityId, status: 'OPEN' } }),
        label: 'recall terbuka',
        href: '/cssd/recalls',
      };
    case 'ADMIN':
      return {
        count: await prisma.device.count({ where: { facilityId, status: 'OUT_OF_SERVICE' } }),
        label: 'mesin tidak layak pakai',
        href: '/cssd/admin',
      };
  }
}
