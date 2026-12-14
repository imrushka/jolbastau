-- Trials are closed by a person, not by the clock: why the client did not come, and whether the manager was asked.
ALTER TABLE "Lesson" ADD COLUMN "noShowReason" TEXT;
ALTER TABLE "Lesson" ADD COLUMN "outcomeAskedAt" TIMESTAMP(3);

-- Shifts are paid from a monthly salary; plans are set per week and per month; payouts are recorded.
ALTER TABLE "PayTerms" DROP COLUMN "shiftRate";
ALTER TABLE "PayTerms" DROP COLUMN "weekPlan";
ALTER TABLE "PayTerms" DROP COLUMN "weekBonus";
ALTER TABLE "PayTerms" DROP COLUMN "monthPlan";
ALTER TABLE "PayTerms" DROP COLUMN "monthBonus";
ALTER TABLE "PayTerms" ADD COLUMN "salary" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "PayTerms" ADD COLUMN "normMinutes" INTEGER NOT NULL DEFAULT 720;
ALTER TABLE "PayTerms" ADD COLUMN "normDays" INTEGER[] DEFAULT ARRAY[1, 2, 3, 4, 5, 6]::INTEGER[];

CREATE TABLE "PayPlan" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "period" TEXT NOT NULL,
    "target" INTEGER NOT NULL,
    "cashBonus" INTEGER NOT NULL DEFAULT 0,
    "raisedBp" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PayPlan_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "Payout" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "period" TEXT NOT NULL,
    "amount" INTEGER NOT NULL,
    "paidDay" TEXT NOT NULL,
    "note" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Payout_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "PayPlan_userId_period_key" ON "PayPlan"("userId", "period");
CREATE INDEX "Payout_userId_period_idx" ON "Payout"("userId", "period");

ALTER TABLE "PayPlan" ADD CONSTRAINT "PayPlan_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Payout" ADD CONSTRAINT "Payout_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
