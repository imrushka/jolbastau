-- Group matching: the language a group is taught in, the smallest group a branch opens,
-- and a client's wish for a group (days, hours, language) kept on their deal.
CREATE TYPE "GroupLang" AS ENUM ('RU', 'KK');
ALTER TABLE "Group" ADD COLUMN "language" "GroupLang";
ALTER TABLE "Branch" ADD COLUMN "groupMin" INTEGER NOT NULL DEFAULT 2;

CREATE TABLE "GroupWish" (
    "id" TEXT NOT NULL,
    "leadId" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "days" TEXT[],
    "fromMin" INTEGER NOT NULL,
    "toMin" INTEGER NOT NULL,
    "lang" TEXT NOT NULL DEFAULT 'ANY',
    "note" TEXT,
    "authorId" TEXT,
    "closedAt" TIMESTAMP(3),
    "closeReason" TEXT,
    "askedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "GroupWish_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "GroupWish_leadId_key" ON "GroupWish"("leadId");
CREATE INDEX "GroupWish_branchId_closedAt_idx" ON "GroupWish"("branchId", "closedAt");
ALTER TABLE "GroupWish" ADD CONSTRAINT "GroupWish_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "GroupWish" ADD CONSTRAINT "GroupWish_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "GroupWish" ADD CONSTRAINT "GroupWish_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
