-- Versi resep set yang eksplisit (issue #4).
-- Data lama: setiap set mendapat resep versi 1 berisi komponennya saat ini (id komponen
-- dipertahankan), lalu setiap kasus dan inspeksi lama menunjuk versi 1 set tray-nya.
-- Baris inspeksi lama tidak diubah: nama dan jumlah harapan yang disalin tetap jadi
-- catatan isi saat itu, dan componentId yang sudah kosong tidak ditautkan ulang.
-- Kolom recipeId wajib (NOT NULL), jadi migrasi gagal utuh bila ada baris tanpa resep.

-- CreateTable
CREATE TABLE "SetRecipe" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "setTemplateId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "createdBy" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SetRecipe_setTemplateId_fkey" FOREIGN KEY ("setTemplateId") REFERENCES "SetTemplate" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- Resep versi 1 untuk setiap set yang sudah ada (id berbentuk UUID v4, waktu ISO UTC seperti tulisan Prisma).
INSERT INTO "SetRecipe" ("id", "setTemplateId", "version", "createdBy", "createdAt")
SELECT
    lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' ||
    substr('89ab', 1 + (abs(random()) % 4), 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6))),
    "id",
    1,
    'migrasi',
    strftime('%Y-%m-%dT%H:%M:%f+00:00', 'now')
FROM "SetTemplate";

-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_Inspection" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "caseId" TEXT NOT NULL,
    "recipeId" TEXT NOT NULL,
    "outcome" TEXT NOT NULL,
    "actualCount" INTEGER NOT NULL,
    "note" TEXT,
    "actorId" TEXT NOT NULL,
    "occurredAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Inspection_caseId_fkey" FOREIGN KEY ("caseId") REFERENCES "ReprocessingCase" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "Inspection_recipeId_fkey" FOREIGN KEY ("recipeId") REFERENCES "SetRecipe" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
INSERT INTO "new_Inspection" ("actorId", "actualCount", "caseId", "id", "note", "occurredAt", "outcome", "recipeId")
SELECT i."actorId", i."actualCount", i."caseId", i."id", i."note", i."occurredAt", i."outcome", r."id"
FROM "Inspection" i
LEFT JOIN "ReprocessingCase" c ON c."id" = i."caseId"
LEFT JOIN "Tray" t ON t."id" = c."trayId"
LEFT JOIN "SetRecipe" r ON r."setTemplateId" = t."setTemplateId" AND r."version" = 1;
DROP TABLE "Inspection";
ALTER TABLE "new_Inspection" RENAME TO "Inspection";
CREATE INDEX "Inspection_caseId_idx" ON "Inspection"("caseId");
CREATE INDEX "Inspection_occurredAt_idx" ON "Inspection"("occurredAt");
CREATE TABLE "new_ReprocessingCase" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "facilityId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "trayId" TEXT NOT NULL,
    "recipeId" TEXT NOT NULL,
    "originUnitId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'RECEIVED',
    "expectedCount" INTEGER NOT NULL,
    "actualCount" INTEGER NOT NULL,
    "conditionNote" TEXT,
    "receivedBy" TEXT NOT NULL,
    "receivedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "recordedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "backdateReason" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    CONSTRAINT "ReprocessingCase_facilityId_fkey" FOREIGN KEY ("facilityId") REFERENCES "Facility" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "ReprocessingCase_trayId_fkey" FOREIGN KEY ("trayId") REFERENCES "Tray" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "ReprocessingCase_recipeId_fkey" FOREIGN KEY ("recipeId") REFERENCES "SetRecipe" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "ReprocessingCase_originUnitId_fkey" FOREIGN KEY ("originUnitId") REFERENCES "Unit" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
INSERT INTO "new_ReprocessingCase" ("actualCount", "backdateReason", "code", "conditionNote", "expectedCount", "facilityId", "id", "originUnitId", "receivedAt", "receivedBy", "recordedAt", "status", "trayId", "version", "recipeId")
SELECT c."actualCount", c."backdateReason", c."code", c."conditionNote", c."expectedCount", c."facilityId", c."id", c."originUnitId", c."receivedAt", c."receivedBy", c."recordedAt", c."status", c."trayId", c."version", r."id"
FROM "ReprocessingCase" c
LEFT JOIN "Tray" t ON t."id" = c."trayId"
LEFT JOIN "SetRecipe" r ON r."setTemplateId" = t."setTemplateId" AND r."version" = 1;
DROP TABLE "ReprocessingCase";
ALTER TABLE "new_ReprocessingCase" RENAME TO "ReprocessingCase";
CREATE INDEX "ReprocessingCase_facilityId_status_idx" ON "ReprocessingCase"("facilityId", "status");
CREATE INDEX "ReprocessingCase_trayId_status_idx" ON "ReprocessingCase"("trayId", "status");
CREATE INDEX "ReprocessingCase_facilityId_receivedAt_idx" ON "ReprocessingCase"("facilityId", "receivedAt");
CREATE UNIQUE INDEX "ReprocessingCase_facilityId_code_key" ON "ReprocessingCase"("facilityId", "code");
CREATE TABLE "new_SetComponent" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "recipeId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "sortOrder" INTEGER NOT NULL,
    CONSTRAINT "SetComponent_recipeId_fkey" FOREIGN KEY ("recipeId") REFERENCES "SetRecipe" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
INSERT INTO "new_SetComponent" ("id", "name", "quantity", "sortOrder", "recipeId")
SELECT s."id", s."name", s."quantity", s."sortOrder", r."id"
FROM "SetComponent" s
LEFT JOIN "SetRecipe" r ON r."setTemplateId" = s."setTemplateId" AND r."version" = 1;
DROP TABLE "SetComponent";
ALTER TABLE "new_SetComponent" RENAME TO "SetComponent";
CREATE INDEX "SetComponent_recipeId_sortOrder_idx" ON "SetComponent"("recipeId", "sortOrder");
CREATE TABLE "new_SetTemplate" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "facilityId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "shelfLifeDays" INTEGER NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 1,
    CONSTRAINT "SetTemplate_facilityId_fkey" FOREIGN KEY ("facilityId") REFERENCES "Facility" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
INSERT INTO "new_SetTemplate" ("active", "code", "description", "facilityId", "id", "name", "shelfLifeDays") SELECT "active", "code", "description", "facilityId", "id", "name", "shelfLifeDays" FROM "SetTemplate";
DROP TABLE "SetTemplate";
ALTER TABLE "new_SetTemplate" RENAME TO "SetTemplate";
CREATE UNIQUE INDEX "SetTemplate_facilityId_code_key" ON "SetTemplate"("facilityId", "code");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

-- CreateIndex
CREATE UNIQUE INDEX "SetRecipe_setTemplateId_version_key" ON "SetRecipe"("setTemplateId", "version");
