-- «Доплатит до»: the day the client promised to pay the rest of an order, how many times it was moved,
-- and when the manager was told about a debtor in a group that is about to start.
ALTER TABLE "Sale" ADD COLUMN "dueDay" TEXT;
ALTER TABLE "Sale" ADD COLUMN "dueMoves" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Sale" ADD COLUMN "groupDebtAskedAt" TIMESTAMP(3);
