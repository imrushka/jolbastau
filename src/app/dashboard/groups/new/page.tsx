import { prisma } from "@/lib/prisma";
import { branchFilter, requireSection } from "@/lib/lms/access";
import { THEORY_COURSE_MIN } from "@/lib/lms/schedule";
import { addDays, fmtHours, todayLocal } from "@/lib/lms/time";
import { Card, PageHeader } from "../../_ui/ui";
import { GroupForm } from "../group-form";

export default async function NewGroupPage() {
  const viewer = await requireSection("groups");
  const scope = branchFilter(viewer);
  const [branches, rooms, teachers] = await Promise.all([
    prisma.branch.findMany({ where: { online: false, autodrom: false, ...(scope.branchId ? { id: scope.branchId } : {}) }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    prisma.room.findMany({ where: scope, select: { id: true, name: true, capacity: true, branchId: true }, orderBy: { name: "asc" } }),
    prisma.teacher.findMany({ where: { active: true, canTheory: true }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
  ]);

  return (
    <>
      <PageHeader title="Новая группа" subtitle={`Курс теории — ${fmtHours(THEORY_COURSE_MIN)}. Расставьте эти часы по занятиям: одинаковым или разным.`} />
      <Card className="max-w-4xl">
        <GroupForm
          branches={branches}
          rooms={rooms}
          teachers={teachers}
          fixedBranchId={viewer.role === "BRANCH_MANAGER" ? viewer.branchId ?? null : null}
          budget={THEORY_COURSE_MIN}
          from={addDays(todayLocal(), 1)}
        />
      </Card>
    </>
  );
}
