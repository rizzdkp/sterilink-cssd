import { describe, expect, it } from 'vitest';
import { verifyAuditChain } from '@/server/audit';
import { prisma } from '@/server/db';
import { audit } from '@/server/workflow';
import { actorByUsername } from './helpers';

describe('rantai hash audit', () => {
  it('baris audit baru memiliki prevHash dan hash yang konsisten dan terdeteksi utuh', async () => {
    const actor = await actorByUsername('latihan.admin');
    const facility = await prisma.facility.create({
      data: { code: `FAC-AUDIT-${Date.now()}`, name: 'RS Uji Audit', timeZone: 'Asia/Jakarta' },
    });
    const scopedActor = { ...actor, facilityId: facility.id };

    await prisma.$transaction(async (tx) => {
      await audit(tx, scopedActor, 'Aksi pertama', 'SET', 'SET-001', ['SET-001'], 'detail 1');
      await audit(tx, scopedActor, 'Aksi kedua', 'SET', 'SET-002', ['SET-002'], 'detail 2');
    });

    const events = await prisma.auditEvent.findMany({
      where: { facilityId: facility.id },
      orderBy: { seq: 'asc' },
    });
    expect(events).toHaveLength(2);
    expect(events[0]?.seq).toBe(1);
    expect(events[0]?.prevHash).toBe('0'.repeat(64));
    expect(events[0]?.hash).toMatch(/^[a-f0-9]{64}$/);
    expect(events[1]?.seq).toBe(2);
    expect(events[1]?.prevHash).toBe(events[0]?.hash);
    expect(events[1]?.hash).toMatch(/^[a-f0-9]{64}$/);

    const result = await verifyAuditChain(facility.id);
    expect(result.status).toBe('ok');
    expect(result.checkedCount).toBe(2);
    expect(result.preChainCount).toBe(0);
    expect(result.brokenAt).toBeNull();
  });

  it('baris lama sebelum migrasi dihitung sebagai sebelum rantai tanpa memutus rantai baru', async () => {
    const actor = await actorByUsername('latihan.admin');
    const facility = await prisma.facility.create({
      data: { code: `FAC-PRE-${Date.now()}`, name: 'RS Uji Pra-Rantai', timeZone: 'Asia/Jakarta' },
    });
    const scopedActor = { ...actor, facilityId: facility.id };

    await prisma.auditEvent.create({
      data: {
        facilityId: facility.id,
        actorId: scopedActor.id,
        actorName: scopedActor.name,
        actorRole: scopedActor.roleLabel,
        action: 'Kejadian lama',
        entityType: 'FACILITY',
        entityCode: 'LAMA-01',
        related: ' LAMA-01 ',
      },
    });

    await prisma.$transaction(async (tx) => {
      await audit(tx, scopedActor, 'Kejadian baru', 'SET', 'BARU-01', ['BARU-01']);
    });

    const result = await verifyAuditChain(facility.id);
    expect(result.status).toBe('ok');
    expect(result.preChainCount).toBe(1);
    expect(result.checkedCount).toBe(1);
  });

  it('perubahan langsung lewat SQL terdeteksi putus di baris tersebut', async () => {
    const actor = await actorByUsername('latihan.admin');
    const facility = await prisma.facility.create({
      data: { code: `FAC-TAMPER-${Date.now()}`, name: 'RS Uji Tamper', timeZone: 'Asia/Jakarta' },
    });
    const scopedActor = { ...actor, facilityId: facility.id };

    await prisma.$transaction(async (tx) => {
      await audit(tx, scopedActor, 'Langkah 1', 'TRAY', 'TRAY-101', ['TRAY-101']);
      await audit(tx, scopedActor, 'Langkah 2', 'TRAY', 'TRAY-102', ['TRAY-102']);
      await audit(tx, scopedActor, 'Langkah 3', 'TRAY', 'TRAY-103', ['TRAY-103']);
    });

    const target = await prisma.auditEvent.findFirstOrThrow({
      where: { facilityId: facility.id, entityCode: 'TRAY-102' },
    });
    await prisma.$executeRawUnsafe(`UPDATE AuditEvent SET detail = 'diubah-diam-diam' WHERE id = ?`, target.id);

    const result = await verifyAuditChain(facility.id);
    expect(result.status).toBe('broken');
    expect(result.brokenAt?.entityCode).toBe('TRAY-102');
  });

  it('penghapusan baris di tengah rantai terdeteksi putus', async () => {
    const actor = await actorByUsername('latihan.admin');
    const facility = await prisma.facility.create({
      data: { code: `FAC-DEL-${Date.now()}`, name: 'RS Uji Hapus', timeZone: 'Asia/Jakarta' },
    });
    const scopedActor = { ...actor, facilityId: facility.id };

    await prisma.$transaction(async (tx) => {
      await audit(tx, scopedActor, 'Langkah 1', 'TRAY', 'DEL-101', ['DEL-101']);
      await audit(tx, scopedActor, 'Langkah 2', 'TRAY', 'DEL-102', ['DEL-102']);
      await audit(tx, scopedActor, 'Langkah 3', 'TRAY', 'DEL-103', ['DEL-103']);
    });

    const target = await prisma.auditEvent.findFirstOrThrow({
      where: { facilityId: facility.id, entityCode: 'DEL-102' },
    });
    await prisma.$executeRawUnsafe(`DELETE FROM AuditEvent WHERE id = ?`, target.id);

    const result = await verifyAuditChain(facility.id);
    expect(result.status).toBe('broken');
    expect(result.brokenAt?.entityCode).toBe('DEL-103');
  });

  it('penulisan bersamaan tidak menghasilkan cabang rantai (prevHash sama)', async () => {
    const actor = await actorByUsername('latihan.admin');
    const facility = await prisma.facility.create({
      data: { code: `FAC-CONC-${Date.now()}`, name: 'RS Uji Konkuren', timeZone: 'Asia/Jakarta' },
    });
    const scopedActor = { ...actor, facilityId: facility.id };

    await Promise.all(
      Array.from({ length: 8 }, (_, index) =>
        prisma.$transaction(async (tx) => {
          await audit(tx, scopedActor, `Aksi ${index + 1}`, 'TRAY', `CONC-${index + 1}`, [`CONC-${index + 1}`]);
        }),
      ),
    );

    const events = await prisma.auditEvent.findMany({
      where: { facilityId: facility.id },
      orderBy: { seq: 'asc' },
    });
    expect(events).toHaveLength(8);
    const prevHashes = new Set(events.map((event) => event.prevHash));
    expect(prevHashes.size).toBe(8);

    const result = await verifyAuditChain(facility.id);
    expect(result.status).toBe('ok');
    expect(result.checkedCount).toBe(8);
  });
});
