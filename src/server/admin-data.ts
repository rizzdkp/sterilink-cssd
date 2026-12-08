// Query baca untuk area Master. Semuanya dibatasi fasilitas admin.
import type { StepOutcome } from '@/generated/prisma/enums';
import { prisma } from './db';
import type { Actor } from './identity';
import { currentRecipe } from './workflow';

export async function getFacilityAdmin(actor: Actor) {
  const [facility, policies] = await Promise.all([
    prisma.facility.findUniqueOrThrow({ where: { id: actor.facilityId } }),
    prisma.monitoringPolicy.findMany({ where: { facilityId: actor.facilityId } }),
  ]);
  return { facility, policies };
}

export async function getUsersAdmin(actor: Actor) {
  const [users, units] = await Promise.all([
    prisma.user.findMany({
      where: { facilityId: actor.facilityId },
      include: { unit: true, sessions: { select: { updatedAt: true }, orderBy: { updatedAt: 'desc' }, take: 1 } },
      orderBy: [{ active: 'desc' }, { name: 'asc' }],
    }),
    prisma.unit.findMany({ where: { facilityId: actor.facilityId, active: true }, orderBy: { code: 'asc' } }),
  ]);
  return { users, units };
}

export async function getSetsAdmin(actor: Actor) {
  const [sets, trays, units] = await Promise.all([
    prisma.setTemplate.findMany({
      where: { facilityId: actor.facilityId },
      include: { recipes: currentRecipe, _count: { select: { trays: true } } },
      orderBy: [{ active: 'desc' }, { name: 'asc' }],
    }),
    prisma.tray.findMany({
      where: { facilityId: actor.facilityId },
      include: { setTemplate: true, homeUnit: true },
      orderBy: [{ active: 'desc' }, { code: 'asc' }],
    }),
    prisma.unit.findMany({ where: { facilityId: actor.facilityId, active: true }, orderBy: { code: 'asc' } }),
  ]);
  return { sets, trays, units };
}

export interface DeviceMaintenanceItem {
  id: string;
  deviceId: string;
  deviceCode: string;
  deviceName: string;
  outageStartedAt: Date | null;
  workDone: string;
  qualificationCycles: number;
  qualificationOutcome: StepOutcome;
  note: string | null;
  recordedBy: string;
  recordedByName: string;
  recordedAt: Date;
}

/** Riwayat pemeliharaan dan kualifikasi ulang mesin terbaru di fasilitas pelaku. */
export async function getDeviceMaintenanceHistory(actor: Actor, limit = 30): Promise<DeviceMaintenanceItem[]> {
  const facilityId = actor.facilityId;
  const rows = await prisma.deviceMaintenance.findMany({
    where: { facilityId },
    include: { device: { select: { code: true, name: true } } },
    orderBy: [{ recordedAt: 'desc' }, { id: 'desc' }],
    take: limit,
  });
  const actorIds = [...new Set(rows.map((item) => item.recordedBy))];
  const users =
    actorIds.length > 0
      ? await prisma.user.findMany({ where: { facilityId, id: { in: actorIds } }, select: { id: true, name: true } })
      : [];
  const nameOf = new Map(users.map((user) => [user.id, user.name]));
  return rows.map((item) => ({
    id: item.id,
    deviceId: item.deviceId,
    deviceCode: item.device.code,
    deviceName: item.device.name,
    outageStartedAt: item.outageStartedAt,
    workDone: item.workDone,
    qualificationCycles: item.qualificationCycles,
    qualificationOutcome: item.qualificationOutcome,
    note: item.note,
    recordedBy: item.recordedBy,
    recordedByName: nameOf.get(item.recordedBy) ?? 'Petugas',
    recordedAt: item.recordedAt,
  }));
}

export async function getPlacesAdmin(actor: Actor) {
  const facilityId = actor.facilityId;
  const [units, locations, devices, maintenances] = await Promise.all([
    prisma.unit.findMany({ where: { facilityId }, orderBy: [{ active: 'desc' }, { code: 'asc' }] }),
    prisma.location.findMany({ where: { facilityId }, orderBy: [{ active: 'desc' }, { code: 'asc' }] }),
    prisma.device.findMany({ where: { facilityId }, orderBy: [{ active: 'desc' }, { code: 'asc' }] }),
    getDeviceMaintenanceHistory(actor),
  ]);

  const outOfService = devices.filter((device) => device.status === 'OUT_OF_SERVICE');
  const latestOutageMaintenance: Record<string, DeviceMaintenanceItem | null> = {};
  if (outOfService.length > 0) {
    const outageRows = await prisma.deviceMaintenance.findMany({
      where: { facilityId, deviceId: { in: outOfService.map((device) => device.id) } },
      include: { device: { select: { code: true, name: true } } },
      orderBy: [{ recordedAt: 'desc' }, { id: 'desc' }],
    });
    const actorIds = [...new Set(outageRows.map((item) => item.recordedBy))];
    const users =
      actorIds.length > 0
        ? await prisma.user.findMany({ where: { facilityId, id: { in: actorIds } }, select: { id: true, name: true } })
        : [];
    const nameOf = new Map(users.map((user) => [user.id, user.name]));

    for (const device of outOfService) {
      const targetOutageMs = device.statusChangedAt?.getTime() ?? null;
      const latest =
        outageRows.find((item) => item.deviceId === device.id && (item.outageStartedAt?.getTime() ?? null) === targetOutageMs) ?? null;
      latestOutageMaintenance[device.id] = latest
        ? {
            id: latest.id,
            deviceId: latest.deviceId,
            deviceCode: latest.device.code,
            deviceName: latest.device.name,
            outageStartedAt: latest.outageStartedAt,
            workDone: latest.workDone,
            qualificationCycles: latest.qualificationCycles,
            qualificationOutcome: latest.qualificationOutcome,
            note: latest.note,
            recordedBy: latest.recordedBy,
            recordedByName: nameOf.get(latest.recordedBy) ?? 'Petugas',
            recordedAt: latest.recordedAt,
          }
        : null;
    }
  }

  return { units, locations, devices, maintenances, latestOutageMaintenance };
}
