-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_RecallItem" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "recallId" TEXT NOT NULL,
    "packageId" TEXT NOT NULL,
    "positionAtOpen" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'IDENTIFIED',
    "note" TEXT,
    "updatedBy" TEXT,
    "updatedAt" DATETIME,
    "unitAckStatus" TEXT,
    "unitAckNote" TEXT,
    "unitAckBy" TEXT,
    "unitAckByName" TEXT,
    "unitAckAt" DATETIME,
    "version" INTEGER NOT NULL DEFAULT 1,
    CONSTRAINT "RecallItem_recallId_fkey" FOREIGN KEY ("recallId") REFERENCES "Recall" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "RecallItem_packageId_fkey" FOREIGN KEY ("packageId") REFERENCES "Package" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
INSERT INTO "new_RecallItem" ("id", "note", "packageId", "positionAtOpen", "recallId", "status", "updatedAt", "updatedBy") SELECT "id", "note", "packageId", "positionAtOpen", "recallId", "status", "updatedAt", "updatedBy" FROM "RecallItem";
DROP TABLE "RecallItem";
ALTER TABLE "new_RecallItem" RENAME TO "RecallItem";
CREATE UNIQUE INDEX "RecallItem_recallId_packageId_key" ON "RecallItem"("recallId", "packageId");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
