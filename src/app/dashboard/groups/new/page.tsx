import { prisma } from "@/lib/prisma";
import { branchFilter, requireSection } from "@/lib/lms/access";
import { PATTERN_KEYS, PATTERNS } from "@/lib/lms/group-match";
import { THEORY_COURSE_MIN } from "@/lib/lms/schedule";
import { addDays, fmtHours, todayLocal } from "@/lib/lms/time";
import { Card, PageHeader } from "../../_ui/ui";
import { GroupForm } from "../group-form";

export default async function NewGroupPage({ searchParams }: PageProps<"/dashboard/groups/new">) {
  const viewer = await requireSection("groups");
  // Opened from «Набор»: the days, the start and the language of the people who wait.
  const sp = await searchParams;
  const one = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : "");
  const pattern = PATTERN_KEYS.find((p) => p === one("days"));
  const preset = pattern
    ? { branchId: one("branch"), language: one("lang"), weekdays: PATTERNS[pattern].days, minutes: Number(one("min")) || undefined, startTime: /^\d{2}:\d{2}$/.test(one("start")) ? one("start") : "19:00", note: `Группа из набора: ${PATTERNS[pattern].label}${one("to") && one("to") !== one("start") ? `, начало с ${one("start")} до ${one("to")}` : `, начало в ${one("start")}`}. Проверьте дату старта, аудиторию и преподавателя. После создания менеджеры получат задачу подтвердить группу с клиентами.` }
    : undefined;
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
          preset={preset}
        />
      </Card>
    </>
  );
}
