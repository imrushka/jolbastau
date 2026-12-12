-- Theory is counted in hours everywhere: a course is 12 hours (720 minutes).

-- Group curriculum length. Groups that already exist keep what their lessons add up to.
ALTER TABLE "Group" ADD COLUMN "totalMinutes" INTEGER NOT NULL DEFAULT 720;
UPDATE "Group" g SET "totalMinutes" = GREATEST(30, COALESCE((
  SELECT ROUND(SUM(EXTRACT(EPOCH FROM (l."endsAt" - l."startsAt")) / 60))::int
  FROM "Lesson" l WHERE l."groupId" = g.id AND l.status = 'SCHEDULED'
), 720));

-- Orders: lessons bought -> minutes bought. Any theory purchase is one 12-hour course.
ALTER TABLE "Sale" RENAME COLUMN "theoryClasses" TO "theoryMinutes";
UPDATE "Sale" SET "theoryMinutes" = 720 WHERE "theoryMinutes" > 0;

-- Refunds of unused theory, now in minutes.
ALTER TABLE "Refund" RENAME COLUMN "theoryClasses" TO "theoryMinutes";
UPDATE "Refund" SET "theoryMinutes" = "theoryMinutes" * 60;

-- Who changed the schedule and how.
CREATE TABLE "ScheduleChange" (
    "id" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "lessonId" TEXT,
    "groupId" TEXT,
    "authorId" TEXT,
    "summary" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ScheduleChange_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ScheduleChange_groupId_createdAt_idx" ON "ScheduleChange"("groupId", "createdAt");
CREATE INDEX "ScheduleChange_lessonId_idx" ON "ScheduleChange"("lessonId");
ALTER TABLE "ScheduleChange" ADD CONSTRAINT "ScheduleChange_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ScheduleChange" ADD CONSTRAINT "ScheduleChange_lessonId_fkey" FOREIGN KEY ("lessonId") REFERENCES "Lesson"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ScheduleChange" ADD CONSTRAINT "ScheduleChange_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "Group"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ScheduleChange" ADD CONSTRAINT "ScheduleChange_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
