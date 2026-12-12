-- Trials belong to a deal and a person; a rescheduled trial points at the one it replaces.
ALTER TABLE "Lesson" ADD COLUMN "leadId" TEXT;
ALTER TABLE "Lesson" ADD COLUMN "rescheduledFromId" TEXT;
ALTER TABLE "Lesson" ADD COLUMN "cancelReason" TEXT;
ALTER TABLE "Lesson" ADD COLUMN "noShowAt" TIMESTAMP(3);
ALTER TABLE "Lesson" ADD COLUMN "createdById" TEXT;
CREATE UNIQUE INDEX "Lesson_rescheduledFromId_key" ON "Lesson"("rescheduledFromId");
CREATE INDEX "Lesson_leadId_idx" ON "Lesson"("leadId");
CREATE INDEX "Lesson_type_startsAt_idx" ON "Lesson"("type", "startsAt");
ALTER TABLE "Lesson" ADD CONSTRAINT "Lesson_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Lesson" ADD CONSTRAINT "Lesson_rescheduledFromId_fkey" FOREIGN KEY ("rescheduledFromId") REFERENCES "Lesson"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Lesson" ADD CONSTRAINT "Lesson_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- A deal is about one person (the contact, or somebody they bring along).
ALTER TABLE "Lead" ADD COLUMN "studentId" TEXT;
CREATE INDEX "Lead_studentId_idx" ON "Lead"("studentId");
ALTER TABLE "Lead" ADD CONSTRAINT "Lead_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "Student"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Existing trials: tie each to the open (else latest) deal of the client it was booked for.
UPDATE "Lesson" l SET "leadId" = (
  SELECT ld.id FROM "Attendance" a
  JOIN "Contact" c ON c."studentId" = a."studentId"
  JOIN "Lead" ld ON ld."contactId" = c.id
  WHERE a."lessonId" = l.id
  ORDER BY (ld."closedAt" IS NULL) DESC, ld."createdAt" DESC LIMIT 1
) WHERE l.type = 'TRIAL';

-- Teachers work at branches, in an order that decides who gets a trial first.
CREATE TABLE "TeacherBranch" (
    "id" TEXT NOT NULL,
    "teacherId" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "priority" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "TeacherBranch_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "TeacherBranch_teacherId_branchId_key" ON "TeacherBranch"("teacherId", "branchId");
CREATE INDEX "TeacherBranch_branchId_priority_idx" ON "TeacherBranch"("branchId", "priority");
ALTER TABLE "TeacherBranch" ADD CONSTRAINT "TeacherBranch_teacherId_fkey" FOREIGN KEY ("teacherId") REFERENCES "Teacher"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "TeacherBranch" ADD CONSTRAINT "TeacherBranch_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Whoever already has roster windows at a branch works there.
INSERT INTO "TeacherBranch" ("id", "teacherId", "branchId", "priority")
SELECT 'tb_' || md5(x."teacherId" || x."branchId"), x."teacherId", x."branchId",
       ROW_NUMBER() OVER (PARTITION BY x."branchId" ORDER BY t."createdAt", t.id)
FROM (SELECT DISTINCT "teacherId", "branchId" FROM "TeacherAvailability") x
JOIN "Teacher" t ON t.id = x."teacherId";
