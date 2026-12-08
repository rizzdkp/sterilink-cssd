import { createHash } from 'node:crypto';
import type { Prisma } from '@/generated/prisma/client';
import { prisma } from './db';
import type { Actor } from './identity';

export const GENESIS_HASH = '0'.repeat(64);

export interface AuditHashInput {
  prevHash: string;
  seq: number;
  facilityId: string;
  occurredAt: Date;
  actorId: string;
  actorName: string;
  actorRole: string;
  action: string;
  entityType: string;
  entityCode: string;
  related: string;
  detail: string | null;
}

export interface AuditWriteInput {
  facilityId: string;
  actorId: string;
  actorName: string;
  actorRole: string;
  action: string;
  entityType: string;
  entityCode: string;
  related: string;
  detail?: string | null;
}

export interface AuditChainVerification {
  status: 'ok' | 'broken' | 'empty';
  checkedCount: number;
  preChainCount: number;
  brokenAt: {
    entityCode: string;
    occurredAt: Date;
    reason: string;
  } | null;
}

/** Hitung SHA-256 kanonik atas field kejadian audit ditambah prevHash. */
export function computeAuditHash(input: AuditHashInput): string {
  const payload = JSON.stringify([
    input.prevHash,
    input.seq,
    input.facilityId,
    input.occurredAt.toISOString(),
    input.actorId,
    input.actorName,
    input.actorRole,
    input.action,
    input.entityType,
    input.entityCode,
    input.related,
    input.detail ?? null,
  ]);
  return createHash('sha256').update(payload).digest('hex');
}

/** Tulis satu baris audit di dalam transaksi yang sama sambil menautkannya ke rantai hash fasilitas. */
export async function writeAuditEvent(tx: Prisma.TransactionClient, input: AuditWriteInput): Promise<void> {
  const last = await tx.auditEvent.findFirst({
    where: { facilityId: input.facilityId, hash: { not: null } },
    orderBy: { seq: 'desc' },
    select: { seq: true, hash: true },
  });
  const seq = (last?.seq ?? 0) + 1;
  const prevHash = last?.hash ?? GENESIS_HASH;
  const occurredAt = new Date();
  const detail = input.detail?.slice(0, 500) ?? null;
  const hash = computeAuditHash({
    prevHash,
    seq,
    facilityId: input.facilityId,
    occurredAt,
    actorId: input.actorId,
    actorName: input.actorName,
    actorRole: input.actorRole,
    action: input.action,
    entityType: input.entityType,
    entityCode: input.entityCode,
    related: input.related,
    detail,
  });

  await tx.auditEvent.create({
    data: {
      facilityId: input.facilityId,
      occurredAt,
      actorId: input.actorId,
      actorName: input.actorName,
      actorRole: input.actorRole,
      action: input.action,
      entityType: input.entityType,
      entityCode: input.entityCode,
      related: input.related,
      detail,
      seq,
      prevHash,
      hash,
    },
  });
}

/** Telusuri rantai hash audit per fasilitas dan laporkan apakah utuh atau putus. */
export async function verifyAuditChain(facilityId: string): Promise<AuditChainVerification> {
  const [preChainCount, chained] = await Promise.all([
    prisma.auditEvent.count({ where: { facilityId, hash: null } }),
    prisma.auditEvent.findMany({
      where: { facilityId, hash: { not: null } },
      orderBy: [{ seq: 'asc' }, { occurredAt: 'asc' }, { id: 'asc' }],
    }),
  ]);

  if (chained.length === 0) {
    return { status: 'empty', checkedCount: 0, preChainCount, brokenAt: null };
  }

  let expectedPrevHash = GENESIS_HASH;
  for (let index = 0; index < chained.length; index++) {
    const row = chained[index]!;
    const expectedSeq = index + 1;
    if (row.seq !== expectedSeq || row.prevHash !== expectedPrevHash) {
      return {
        status: 'broken',
        checkedCount: index,
        preChainCount,
        brokenAt: {
          entityCode: row.entityCode,
          occurredAt: row.occurredAt,
          reason: row.seq !== expectedSeq ? 'Urutan rantai terputus.' : 'Hash pendahulu tidak cocok.',
        },
      };
    }

    const expectedHash = computeAuditHash({
      prevHash: expectedPrevHash,
      seq: expectedSeq,
      facilityId: row.facilityId,
      occurredAt: row.occurredAt,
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
      return {
        status: 'broken',
        checkedCount: index,
        preChainCount,
        brokenAt: {
          entityCode: row.entityCode,
          occurredAt: row.occurredAt,
          reason: 'Isi kejadian tidak sesuai dengan hash tersimpan.',
        },
      };
    }
    expectedPrevHash = row.hash;
  }

  return { status: 'ok', checkedCount: chained.length, preChainCount, brokenAt: null };
}

/** Catat pengunduhan berkas backup ke jejak audit. */
export async function recordBackupDownload(actor: Actor, name: string): Promise<void> {
  await prisma.$transaction((tx) =>
    writeAuditEvent(tx, {
      facilityId: actor.facilityId,
      actorId: actor.id,
      actorName: actor.name,
      actorRole: actor.roleLabel,
      action: 'Backup diunduh',
      entityType: 'BACKUP',
      entityCode: name,
      related: ` ${name} `,
    }),
  );
}
