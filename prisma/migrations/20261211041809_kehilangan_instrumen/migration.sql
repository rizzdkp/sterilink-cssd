-- AlterTable
ALTER TABLE "ReturnManifestLine" ADD COLUMN "declaredNote" TEXT;

-- CreateTable
CREATE TABLE "ManifestLineComponent" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "lineId" TEXT NOT NULL,
    "componentId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "expected" INTEGER NOT NULL,
    "declared" INTEGER NOT NULL,
    CONSTRAINT "ManifestLineComponent_lineId_fkey" FOREIGN KEY ("lineId") REFERENCES "ReturnManifestLine" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "ManifestLineComponent_componentId_fkey" FOREIGN KEY ("componentId") REFERENCES "SetComponent" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "InstrumentLoss" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "facilityId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "caseId" TEXT NOT NULL,
    "inspectionId" TEXT NOT NULL,
    "trayId" TEXT NOT NULL,
    "setTemplateId" TEXT NOT NULL,
    "unitId" TEXT NOT NULL,
    "componentId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "kind" TEXT NOT NULL,
    "origin" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'REPORTED',
    "note" TEXT NOT NULL,
    "reportedBy" TEXT NOT NULL,
    "reportedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "requestRef" TEXT,
    "requestedBy" TEXT,
    "requestedAt" DATETIME,
    "resolutionNote" TEXT,
    "resolvedBy" TEXT,
    "resolvedAt" DATETIME,
    "version" INTEGER NOT NULL DEFAULT 1,
    CONSTRAINT "InstrumentLoss_facilityId_fkey" FOREIGN KEY ("facilityId") REFERENCES "Facility" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "InstrumentLoss_caseId_fkey" FOREIGN KEY ("caseId") REFERENCES "ReprocessingCase" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "InstrumentLoss_inspectionId_fkey" FOREIGN KEY ("inspectionId") REFERENCES "Inspection" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "InstrumentLoss_trayId_fkey" FOREIGN KEY ("trayId") REFERENCES "Tray" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "InstrumentLoss_setTemplateId_fkey" FOREIGN KEY ("setTemplateId") REFERENCES "SetTemplate" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "InstrumentLoss_unitId_fkey" FOREIGN KEY ("unitId") REFERENCES "Unit" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "InstrumentLoss_componentId_fkey" FOREIGN KEY ("componentId") REFERENCES "SetComponent" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "ManifestLineComponent_lineId_componentId_key" ON "ManifestLineComponent"("lineId", "componentId");

-- CreateIndex
CREATE INDEX "InstrumentLoss_facilityId_status_idx" ON "InstrumentLoss"("facilityId", "status");

-- CreateIndex
CREATE INDEX "InstrumentLoss_caseId_idx" ON "InstrumentLoss"("caseId");

-- CreateIndex
CREATE INDEX "InstrumentLoss_trayId_idx" ON "InstrumentLoss"("trayId");

-- CreateIndex
CREATE UNIQUE INDEX "InstrumentLoss_facilityId_code_key" ON "InstrumentLoss"("facilityId", "code");
