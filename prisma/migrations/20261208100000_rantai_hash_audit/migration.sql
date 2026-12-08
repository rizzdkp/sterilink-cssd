-- AlterTable
ALTER TABLE "AuditEvent" ADD COLUMN "hash" TEXT;
ALTER TABLE "AuditEvent" ADD COLUMN "prevHash" TEXT;
ALTER TABLE "AuditEvent" ADD COLUMN "seq" INTEGER;

-- CreateIndex
CREATE UNIQUE INDEX "AuditEvent_facilityId_seq_key" ON "AuditEvent"("facilityId", "seq");

-- CreateIndex
CREATE UNIQUE INDEX "AuditEvent_facilityId_prevHash_key" ON "AuditEvent"("facilityId", "prevHash");
