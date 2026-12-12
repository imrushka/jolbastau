-- Online branches, per-branch discount cap and certificate term
ALTER TABLE "Branch" ADD COLUMN "online" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "maxDiscountPct" INTEGER NOT NULL DEFAULT 20,
  ADD COLUMN "certDays" INTEGER NOT NULL DEFAULT 75;

-- Versioned price lists
CREATE TABLE "PriceList" (
  "id" TEXT NOT NULL,
  "branchId" TEXT NOT NULL,
  "data" JSONB NOT NULL,
  "note" TEXT,
  "authorId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PriceList_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "PriceList_branchId_createdAt_idx" ON "PriceList"("branchId", "createdAt" DESC);
ALTER TABLE "PriceList" ADD CONSTRAINT "PriceList_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PriceList" ADD CONSTRAINT "PriceList_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Orders
CREATE TYPE "TheoryFormat" AS ENUM ('NONE', 'OFFLINE', 'ONLINE');
CREATE TYPE "Transmission" AS ENUM ('AUTO', 'MANUAL');
CREATE TYPE "InstructorPref" AS ENUM ('ANY', 'FEMALE', 'MALE');
CREATE TYPE "PaymentMethod" AS ENUM ('KASPI', 'KASPI_RED', 'CASH', 'CARD', 'OTHER');

ALTER TABLE "Sale" ADD COLUMN "leadId" TEXT,
  ADD COLUMN "priceListId" TEXT,
  ADD COLUMN "packageId" TEXT,
  ADD COLUMN "packageName" TEXT,
  ADD COLUMN "theoryFormat" "TheoryFormat" NOT NULL DEFAULT 'NONE',
  ADD COLUMN "cityHours" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "ownCarHours" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "transmission" "Transmission",
  ADD COLUMN "instructorPref" "InstructorPref" NOT NULL DEFAULT 'ANY',
  ADD COLUMN "listPrice" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "discountPct" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "discountReason" TEXT,
  ADD COLUMN "spravkaIssuedAt" TIMESTAMP(3),
  ADD COLUMN "pddOpenedAt" TIMESTAMP(3),
  ADD COLUMN "certLaunchedAt" TIMESTAMP(3),
  ADD COLUMN "certReceivedAt" TIMESTAMP(3),
  ADD COLUMN "cancelledAt" TIMESTAMP(3),
  ADD COLUMN "cancelReason" TEXT;
CREATE INDEX "Sale_leadId_idx" ON "Sale"("leadId");
CREATE INDEX "Sale_studentId_idx" ON "Sale"("studentId");
ALTER TABLE "Sale" ADD CONSTRAINT "Sale_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Sale" ADD CONSTRAINT "Sale_priceListId_fkey" FOREIGN KEY ("priceListId") REFERENCES "PriceList"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "Payment" (
  "id" TEXT NOT NULL,
  "saleId" TEXT NOT NULL,
  "amount" INTEGER NOT NULL,
  "method" "PaymentMethod" NOT NULL DEFAULT 'KASPI',
  "note" TEXT,
  "authorId" TEXT,
  "cancelledAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Payment_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "Payment_saleId_idx" ON "Payment"("saleId");
CREATE INDEX "Payment_createdAt_idx" ON "Payment"("createdAt");
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_saleId_fkey" FOREIGN KEY ("saleId") REFERENCES "Sale"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Sales recorded before payments existed were paid in full on the spot.
INSERT INTO "Payment" ("id", "saleId", "amount", "method", "authorId", "createdAt")
SELECT 'pay_' || "id", "id", "amount", 'OTHER', "managerId", "createdAt" FROM "Sale" WHERE "amount" > 0;
UPDATE "Sale" SET "listPrice" = "amount";

-- Funnel stage «Предоплата», just before the closed stages. A deal gets there by itself when a part payment is taken.
UPDATE "LeadStage" SET "position" = "position" + 1 WHERE "kind" IN ('WON', 'LOST');
INSERT INTO "LeadStage" ("id", "name", "color", "position", "kind")
SELECT 'stage_prepay', 'Предоплата', '#87f2c0', COALESCE((SELECT MAX("position") FROM "LeadStage" WHERE "kind" IN ('INBOX', 'OPEN')), 0) + 1, 'OPEN'
WHERE NOT EXISTS (SELECT 1 FROM "LeadStage" WHERE "id" = 'stage_prepay');

-- Loss reason used when an order is cancelled after money was taken.
INSERT INTO "LossReason" ("id", "name", "position")
SELECT 'reason_prepay_cancel', 'Отказ после предоплаты', COALESCE((SELECT MAX("position") FROM "LossReason"), 0) + 1
WHERE NOT EXISTS (SELECT 1 FROM "LossReason" WHERE "id" = 'reason_prepay_cancel');
