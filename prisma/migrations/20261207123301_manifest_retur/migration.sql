-- CreateTable
CREATE TABLE "ReturnManifest" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "facilityId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "originUnitId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "note" TEXT,
    "createdBy" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" DATETIME,
    "version" INTEGER NOT NULL DEFAULT 1,
    CONSTRAINT "ReturnManifest_facilityId_fkey" FOREIGN KEY ("facilityId") REFERENCES "Facility" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "ReturnManifest_originUnitId_fkey" FOREIGN KEY ("originUnitId") REFERENCES "Unit" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ReturnManifestLine" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "manifestId" TEXT NOT NULL,
    "trayId" TEXT NOT NULL,
    "declaredCount" INTEGER NOT NULL,
    "outcome" TEXT NOT NULL DEFAULT 'PENDING',
    "caseId" TEXT,
    "note" TEXT,
    "closedBy" TEXT,
    "closedAt" DATETIME,
    CONSTRAINT "ReturnManifestLine_manifestId_fkey" FOREIGN KEY ("manifestId") REFERENCES "ReturnManifest" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "ReturnManifestLine_trayId_fkey" FOREIGN KEY ("trayId") REFERENCES "Tray" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "ReturnManifestLine_caseId_fkey" FOREIGN KEY ("caseId") REFERENCES "ReprocessingCase" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "ReturnManifest_facilityId_status_createdAt_idx" ON "ReturnManifest"("facilityId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "ReturnManifest_originUnitId_status_idx" ON "ReturnManifest"("originUnitId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "ReturnManifest_facilityId_code_key" ON "ReturnManifest"("facilityId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "ReturnManifestLine_caseId_key" ON "ReturnManifestLine"("caseId");

-- CreateIndex
CREATE INDEX "ReturnManifestLine_trayId_outcome_idx" ON "ReturnManifestLine"("trayId", "outcome");

-- CreateIndex
CREATE UNIQUE INDEX "ReturnManifestLine_manifestId_trayId_key" ON "ReturnManifestLine"("manifestId", "trayId");
