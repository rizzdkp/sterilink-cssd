-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_Package" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "facilityId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "loadId" TEXT,
    "caseId" TEXT,
    "trayId" TEXT,
    "setTemplateId" TEXT,
    "originUnitId" TEXT,
    "materialLot" TEXT,
    "qualityStatus" TEXT NOT NULL DEFAULT 'PENDING',
    "position" TEXT NOT NULL DEFAULT 'CSSD',
    "locationId" TEXT,
    "destinationUnitId" TEXT,
    "blocked" BOOLEAN NOT NULL DEFAULT false,
    "reservedRequestId" TEXT,
    "reservedAt" DATETIME,
    "expiresAt" DATETIME,
    "printCount" INTEGER NOT NULL DEFAULT 0,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Package_facilityId_fkey" FOREIGN KEY ("facilityId") REFERENCES "Facility" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "Package_loadId_fkey" FOREIGN KEY ("loadId") REFERENCES "Load" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Package_caseId_fkey" FOREIGN KEY ("caseId") REFERENCES "ReprocessingCase" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Package_trayId_fkey" FOREIGN KEY ("trayId") REFERENCES "Tray" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Package_setTemplateId_fkey" FOREIGN KEY ("setTemplateId") REFERENCES "SetTemplate" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Package_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "Location" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Package_destinationUnitId_fkey" FOREIGN KEY ("destinationUnitId") REFERENCES "Unit" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Package_reservedRequestId_fkey" FOREIGN KEY ("reservedRequestId") REFERENCES "UnitRequest" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_Package" ("blocked", "caseId", "code", "createdAt", "destinationUnitId", "expiresAt", "facilityId", "id", "loadId", "locationId", "materialLot", "originUnitId", "position", "printCount", "qualityStatus", "setTemplateId", "trayId", "version") SELECT "blocked", "caseId", "code", "createdAt", "destinationUnitId", "expiresAt", "facilityId", "id", "loadId", "locationId", "materialLot", "originUnitId", "position", "printCount", "qualityStatus", "setTemplateId", "trayId", "version" FROM "Package";
DROP TABLE "Package";
ALTER TABLE "new_Package" RENAME TO "Package";
CREATE INDEX "Package_loadId_idx" ON "Package"("loadId");
CREATE INDEX "Package_facilityId_position_qualityStatus_idx" ON "Package"("facilityId", "position", "qualityStatus");
CREATE INDEX "Package_facilityId_expiresAt_idx" ON "Package"("facilityId", "expiresAt");
CREATE INDEX "Package_facilityId_reservedRequestId_idx" ON "Package"("facilityId", "reservedRequestId");
CREATE UNIQUE INDEX "Package_facilityId_code_key" ON "Package"("facilityId", "code");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
