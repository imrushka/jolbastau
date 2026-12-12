import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { canManageBranch, requireSection } from "@/lib/lms/access";
import { courseHours } from "@/lib/lms/schedule";
import { fmtHours, fmtRange, localParts, minutesBetween, todayLocal } from "@/lib/lms/time";
import { replanGroup } from "../../../_actions/groups";
import { ActionForm, SubmitButton } from "../../../_ui/form";
import { Card, LinkButton, PageHeader } from "../../../_ui/ui";
import { ScheduleBuilder } from "../../schedule-builder";

/** Re-plan the part of the course that has not been taught yet. */
export default async function GroupSchedulePage({ params }: PageProps<"/dashboard/groups/[id]/schedule">) {
  const { id } = await params;
  const viewer = await requireSection("groups");
  const group = await prisma.group.findUnique({
    where: { id },
    include: { branch: true, room: true, teacher: true, lessons: { orderBy: { startsAt: "asc" } }, _count: { select: { memberships: { where: { leftAt: null } } } } },
  });
  if (!group) notFound();
  if (!canManageBranch(viewer, group.branchId)) redirect("/dashboard/groups");

  const now = new Date();
  // What a re-plan replaces: lessons that have not started and have no card. Everything else is fixed.
  const open = group.lessons.filter((l) => l.startsAt > now && !l.cardSubmittedAt);
  const fixed = group.lessons.filter((l) => !(l.startsAt > now && !l.cardSubmittedAt));
  const kept = courseHours(group.totalMinutes, fixed);
  const budget = kept.unplaced;
  const initial = open
    .filter((l) => l.status === "SCHEDULED")
    .map((l) => ({ date: localParts(l.startsAt).date, startTime: localParts(l.startsAt).time, minutes: minutesBetween(l.startsAt, l.endsAt) }));

  return (
    <>
      <PageHeader
        title={`Расписание · ${group.name}`}
        subtitle={`${group.branch.name} · ${group.room.name} · ${group.teacher?.name ?? "преподаватель не назначен"} · студентов: ${group._count.memberships}`}
        actions={<LinkButton href={`/dashboard/groups/${group.id}`} variant="secondary">Назад к группе</LinkButton>}
      />
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
        <Card title="Оставшиеся занятия">
          {budget <= 0 ? (
            <p className="text-sm text-gray-500">Весь курс ({fmtHours(group.totalMinutes)}) уже проведён или идёт — расставлять нечего.</p>
          ) : (
            <ActionForm action={replanGroup}>
              <input type="hidden" name="groupId" value={group.id} />
              <ScheduleBuilder budget={budget} from={todayLocal()} initial={initial} context={{ groupId: group.id }} />
              <p className="text-xs text-gray-500">
                После сохранения занятия из списка заменят все ещё не начавшиеся занятия группы. Студенты группы будут записаны на новые занятия; их занятость тоже проверяется.
              </p>
              <div><SubmitButton>Сохранить расписание</SubmitButton></div>
            </ActionForm>
          )}
        </Card>
        <Card title="Уже не изменить" className="h-fit">
          <p className="mb-2 text-sm text-gray-600">
            Проведено {fmtHours(kept.conducted)}{kept.planned > 0 && `, идёт или ждёт карточку ${fmtHours(kept.planned)}`} из {fmtHours(group.totalMinutes)}.
          </p>
          {fixed.filter((l) => l.status === "SCHEDULED").length === 0 ? (
            <p className="text-sm text-gray-400">Занятий ещё не было</p>
          ) : (
            <ol className="divide-y divide-gray-100 text-sm text-gray-600">
              {fixed.filter((l) => l.status === "SCHEDULED").map((l) => (
                <li key={l.id} className="flex items-center justify-between gap-2 py-1.5">
                  <Link href={`/dashboard/lessons/${l.id}`} className="hover:underline">№{l.number} · {fmtRange(l.startsAt, l.endsAt)}</Link>
                  <span className="text-xs text-gray-400">{fmtHours(minutesBetween(l.startsAt, l.endsAt))}</span>
                </li>
              ))}
            </ol>
          )}
        </Card>
      </div>
    </>
  );
}
