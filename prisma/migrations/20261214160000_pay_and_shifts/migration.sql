-- Pay terms of staff (commission, shift rate, weekly and monthly plans) and their shifts at the branch.
CREATE TABLE "PayTerms" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "fromDay" TEXT NOT NULL,
    "commissionBp" INTEGER NOT NULL DEFAULT 0,
    "shiftRate" INTEGER NOT NULL DEFAULT 0,
    "weekPlan" INTEGER NOT NULL DEFAULT 0,
    "weekBonus" INTEGER NOT NULL DEFAULT 0,
    "monthPlan" INTEGER NOT NULL DEFAULT 0,
    "monthBonus" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PayTerms_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "Shift" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "day" TEXT NOT NULL,
    "fromMin" INTEGER NOT NULL,
    "toMin" INTEGER NOT NULL,
    "editedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Shift_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "PayTerms_userId_fromDay_key" ON "PayTerms"("userId", "fromDay");
CREATE UNIQUE INDEX "Shift_userId_day_key" ON "Shift"("userId", "day");
CREATE INDEX "Shift_day_idx" ON "Shift"("day");

ALTER TABLE "PayTerms" ADD CONSTRAINT "PayTerms_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Shift" ADD CONSTRAINT "Shift_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
