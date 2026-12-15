import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { branchFilter, canSee, requireSection } from "@/lib/lms/access";
import { fmtDateTime, WEEKDAY_SHORT } from "@/lib/lms/time";
import { addAvailability, addTeacherToBranch, moveTeacherPriority, removeTeacherFromBranch } from "../../_actions/roster";
import { WeekdayPicker } from "../../branches/fields";
import { Select, TimeInput } from "../../_ui/controls";
import { ActionForm, ConfirmButton, SubmitButton } from "../../_ui/form";
import { Card, Field, PageHeader, toOptions } from "../../_ui/ui";
import { HandOverButton, RosterHeat, TrialTabs, WindowChip } from "../parts";

export const metadata = { title: "Пробные · график" };

/** Who takes trials at a branch, in which order and in which hours — the source of the free-time tiles. */
export default async function RosterPage({ searchParams }: PageProps<"/dashboard/trials/roster">) {
  const viewer = await requireSection("trials");
  const sp = await searchParams;
  const scope = branchFilter(viewer);
  const canEdit = viewer.role === "ADMIN" || viewer.role === "BRANCH_MANAGER";
  const seeTeachers = canSee(viewer, "teachers");

  const branches = await prisma.branch.findMany({ where: { online: false, autodrom: false, ...(scope.branchId ? { id: scope.branchId } : {}) }, orderBy: { name: "asc" } });
  const branch = branches.find((b) => b.id === sp.branch) ?? branches[0];
  if (!branch) {
    return (
      <>
        <PageHeader title="Пробные" />
        <TrialTabs />
        <p className="text-sm text-gray-500">Сначала создайте филиал с аудиторией для пробных.</p>
      </>
    );
  }

  const now = new Date();
  const [members, ahead, others, log, students, trialRooms] = await Promise.all([
    prisma.teacherBranch.findMany({
      where: { branchId: branch.id },
      orderBy: [{ priority: "asc" }, { createdAt: "asc" }],
      include: { teacher: { select: { id: true, name: true, active: true, availability: { orderBy: [{ weekday: "asc" }, { startTime: "asc" }], include: { branch: { select: { name: true } } } } } } },
    }),
    prisma.lesson.groupBy({ by: ["teacherId"], where: { type: "TRIAL", status: "SCHEDULED", branchId: branch.id, startsAt: { gt: now } }, _count: true }),
    prisma.teacher.findMany({ where: { active: true, branches: { none: { branchId: branch.id } } }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    prisma.scheduleChange.findMany({ where: { branchId: branch.id, lessonId: null, groupId: null, summary: { startsWith: "График" } }, orderBy: { createdAt: "desc" }, take: 25, include: { author: { select: { name: true } } } }),
    prisma.student.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
    prisma.room.count({ where: { branchId: branch.id, trialPriority: { not: null } } }),
  ]);
  const aheadOf = new Map(ahead.map((a) => [a.teacherId, a._count]));
  // Everything the free-time tiles depend on: who, in which order, which hours, and the branch itself.
  const stamp = [branch.opensAt, branch.closesAt, branch.workDays.join(""), trialRooms, ...members.map((m) => `${m.teacherId}:${m.teacher.active ? 1 : 0}:${m.teacher.availability.map((a) => a.id).join(",")}`), ...ahead.map((a) => `${a.teacherId}=${a._count}`)].join("|");

  return (
    <>
      <PageHeader title="Пробные" subtitle="Кто ведёт пробные, в какие часы и в каком порядке" />
      <TrialTabs />

      {branches.length > 1 && (
        <form method="get" action="/dashboard/trials/roster" className="mb-4">
          <Select name="branch" defaultValue={branch.id} autoSubmit search={false} aria-label="Филиал" className="w-56 rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-sm outline-none focus:border-gray-900" options={toOptions(branches)} />
        </form>
      )}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="flex min-w-0 flex-col gap-6">
          <Card title={`Преподаватели · ${branch.name}`}>
            <p className="mb-3 text-sm text-gray-500">
              Пробный получает первый по списку, кто свободен в это время. Филиал работает {branch.opensAt}–{branch.closesAt}, {branch.workDays.map((d) => WEEKDAY_SHORT[d - 1]).join(", ")}.
              {!canEdit && " Менять график могут администратор и управляющий филиалом."}
            </p>
            {trialRooms === 0 && <p className="mb-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">В филиале нет аудитории для пробных — свободного времени не будет, пока её не отметить в карточке филиала.</p>}
            {members.length === 0 && <p className="text-sm text-gray-400">В филиале пока никто не ведёт пробные.</p>}
            <ol className="flex flex-col divide-y divide-gray-100">
              {members.map((m, i) => {
                const t = m.teacher;
                const here = t.availability.filter((a) => a.branchId === branch.id);
                const elsewhere = t.availability.filter((a) => a.branchId !== branch.id);
                const n = aheadOf.get(t.id) ?? 0;
                return (
                  <li key={m.id} className="py-4 first:pt-0 last:pb-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-gray-900 text-xs font-semibold text-white" title="Место в очереди">{i + 1}</span>
                      {seeTeachers ? <Link href={`/dashboard/teachers/${t.id}`} className="font-semibold text-gray-900 hover:underline">{t.name}</Link> : <span className="font-semibold text-gray-900">{t.name}</span>}
                      {!t.active && <span className="rounded-full bg-gray-200 px-2 py-0.5 text-xs font-medium text-gray-600">не работает</span>}
                      <Link href={`/dashboard/trials?teacher=${t.id}&when=now`} className={`text-xs underline [@media(pointer:coarse)]:py-1.5 ${n ? "text-gray-700" : "text-gray-400"}`}>пробных впереди: {n}</Link>
                      {canEdit && (
                        <span className="ml-auto flex items-center gap-1">
                          <ActionForm action={moveTeacherPriority} className="flex gap-1">
                            <input type="hidden" name="branchId" value={branch.id} />
                            <input type="hidden" name="teacherId" value={t.id} />
                            <button name="what" value="up" disabled={i === 0} aria-label="Выше в очереди" className="h-8 w-8 rounded-lg border border-gray-300 text-sm text-gray-600 hover:border-gray-900 disabled:opacity-30 [@media(pointer:coarse)]:h-10 [@media(pointer:coarse)]:w-10">↑</button>
                            <button name="what" value="down" disabled={i === members.length - 1} aria-label="Ниже в очереди" className="h-8 w-8 rounded-lg border border-gray-300 text-sm text-gray-600 hover:border-gray-900 disabled:opacity-30 [@media(pointer:coarse)]:h-10 [@media(pointer:coarse)]:w-10">↓</button>
                          </ActionForm>
                        </span>
                      )}
                    </div>

                    <div className="mt-2.5 flex flex-wrap gap-1.5">
                      {here.length === 0 && <span className="text-sm text-amber-700">Часы не заданы — пробные этому преподавателю не назначаются</span>}
                      {here.map((a) => (
                        <WindowChip key={a.id} id={a.id} canEdit={canEdit} day={WEEKDAY_SHORT[a.weekday - 1]} start={a.startTime} end={a.endTime} from={branch.opensAt} to={branch.closesAt} />
                      ))}
                      {elsewhere.map((a) => (
                        <span key={a.id} className="inline-flex items-center gap-1 rounded-lg bg-gray-100 px-2.5 py-1 text-sm text-gray-500" title="В это время преподаватель занят в другом филиале">
                          <b className="font-semibold">{WEEKDAY_SHORT[a.weekday - 1]}</b> {a.startTime}–{a.endTime} · {a.branch.name}
                        </span>
                      ))}
                    </div>

                    {canEdit && (
                      <div className="mt-3 flex flex-wrap items-start gap-2">
                        <details className="min-w-0 open:basis-full">
                          <summary className="inline-flex cursor-pointer list-none items-center rounded-lg border border-gray-300 bg-white px-2.5 py-1 text-xs font-medium text-gray-700 hover:border-gray-900">+ Часы работы</summary>
                          <ActionForm action={addAvailability} className="mt-3 flex flex-col gap-3 rounded-xl bg-gray-50 p-3" resetOnSuccess>
                            <input type="hidden" name="teacherId" value={t.id} />
                            <input type="hidden" name="branchId" value={branch.id} />
                            <WeekdayPicker name="weekdays" label="Дни" selected={[]} />
                            <div className="grid max-w-xs grid-cols-2 gap-3">
                              <Field label="С"><TimeInput name="startTime" required defaultValue={branch.opensAt} from={branch.opensAt} to={branch.closesAt} /></Field>
                              <Field label="До"><TimeInput name="endTime" required defaultValue={branch.closesAt} from={branch.opensAt} to={branch.closesAt} /></Field>
                            </div>
                            <p className="text-xs text-gray-500">Если на выбранный день часы уже заданы и пересекаются с новыми, новые их заменят.</p>
                            <div><SubmitButton variant="secondary" size="sm">Сохранить часы</SubmitButton></div>
                          </ActionForm>
                        </details>
                        <span className="ml-auto" />
                        <HandOverButton teacherId={t.id} branchId={branch.id} count={n} />
                        <ActionForm action={removeTeacherFromBranch} className="flex max-w-full flex-col items-end gap-2">
                          <input type="hidden" name="branchId" value={branch.id} />
                          <input type="hidden" name="teacherId" value={t.id} />
                          <ConfirmButton>Убрать из филиала</ConfirmButton>
                        </ActionForm>
                      </div>
                    )}
                  </li>
                );
              })}
            </ol>

            {canEdit && (
              <ActionForm action={addTeacherToBranch} className="mt-5 flex flex-col gap-2 border-t border-gray-100 pt-4" resetOnSuccess>
                <input type="hidden" name="branchId" value={branch.id} />
                <p className="text-sm font-medium text-gray-700">Добавить преподавателя в филиал</p>
                {others.length === 0 ? <p className="text-sm text-gray-400">Все работающие преподаватели уже здесь. Нового человека заведите в разделе «Преподаватели».</p> : (
                  <div className="flex flex-wrap gap-2">
                    <Select name="teacherId" required placeholder="Выберите преподавателя" className="w-64 rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm outline-none focus:border-gray-900" options={toOptions(others)} />
                    <SubmitButton variant="secondary">Добавить</SubmitButton>
                  </div>
                )}
              </ActionForm>
            )}
          </Card>

          <Card title="Изменения графика">
            {log.length === 0 ? <p className="text-sm text-gray-400">Пока без изменений</p> : (
              <ul className="flex flex-col gap-2 text-sm">
                {log.map((c) => (
                  <li key={c.id}>{c.summary.replace(/^График:\s*/, "")}<span className="text-xs text-gray-400"> · {fmtDateTime(c.createdAt)}{c.author?.name && ` · ${c.author.name}`}</span></li>
                ))}
              </ul>
            )}
          </Card>
        </div>

        <div className="min-w-0">
          <Card title="Свободное время">
            <p className="mb-3 text-sm text-gray-500">Считается из графика слева и занятости аудиторий. Нажмите на плитку, чтобы записать на это время.</p>
            <RosterHeat key={branch.id} branchId={branch.id} students={students} stamp={stamp} />
          </Card>
        </div>
      </div>
    </>
  );
}
