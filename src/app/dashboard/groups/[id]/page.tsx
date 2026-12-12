import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { canManageBranch, requireSection } from "@/lib/lms/access";
import { getBalances } from "@/lib/lms/queries";
import { teacherWarning } from "@/lib/lms/schedule";
import { fmtDate, fmtRange, fmtTime, WEEKDAY_SHORT } from "@/lib/lms/time";
import { addStudentToGroup, deleteGroup, removeStudentFromGroup, updateGroup } from "../../_actions/groups";
import { Select } from "../../_ui/controls";
import { ActionForm, ConfirmButton, SubmitButton } from "../../_ui/form";
import { RoomField, SelectField } from "../../_ui/pickers";
import { Badge, Card, Field, inputCls, LinkButton, PageHeader } from "../../_ui/ui";

export default async function GroupPage({ params }: PageProps<"/dashboard/groups/[id]">) {
  const { id } = await params;
  const viewer = await requireSection("groups");
  const group = await prisma.group.findUnique({
    where: { id },
    include: {
      branch: true,
      teacher: true,
      room: true,
      memberships: { include: { student: true }, orderBy: { joinedAt: "asc" } },
      lessons: { include: { teacher: true, room: true, _count: { select: { attendances: true } } }, orderBy: { startsAt: "asc" } },
    },
  });
  if (!group) notFound();
  if (!canManageBranch(viewer, group.branchId)) redirect("/dashboard/groups");

  const active = group.memberships.filter((m) => !m.leftAt);
  const former = group.memberships.filter((m) => m.leftAt);
  const balances = await getBalances(active.map((m) => m.studentId));
  const now = new Date();
  const remainingLessons = group.lessons.filter((l) => l.startsAt > now && l.status === "SCHEDULED").length;
  const full = active.length >= group.room.capacity;
  const over = active.length > group.room.capacity;
  const warn = teacherWarning({ teacherId: group.teacherId, firstLessonAt: group.firstLessonAt, lastLessonAt: group.lessons.at(-1)?.endsAt }, now);

  const [candidates, rooms, teachers] = await Promise.all([
    prisma.student.findMany({
      where: { memberships: { none: { groupId: group.id, leftAt: null } } },
      select: { id: true, name: true, memberships: { where: { leftAt: null }, select: { group: { select: { name: true } } } } },
      orderBy: { name: "asc" },
    }),
    prisma.room.findMany({ where: { branchId: group.branchId }, include: { branch: true }, orderBy: { name: "asc" } }),
    prisma.teacher.findMany({ where: { active: true, canTheory: true }, orderBy: { name: "asc" } }),
  ]);

  return (
    <>
      <PageHeader
        title={group.name}
        subtitle={`${group.branch.name} · ${group.room.name} · ${group.teacher?.name ?? "преподаватель не назначен"} · ${group.weekdays.map((d) => WEEKDAY_SHORT[d - 1]).join(", ")} в ${fmtTime(group.firstLessonAt)}, ${group.durationMin} мин · ${fmtDate(group.firstLessonAt)} — ${group.lessons.at(-1) ? fmtDate(group.lessons.at(-1)!.startsAt) : "—"}`}
        actions={<LinkButton href={`/dashboard/schedule?branch=${group.branchId}&group=${group.id}`} variant="secondary">В расписании</LinkButton>}
      />

      {warn && (
        <p className={`mb-4 rounded-xl px-4 py-3 text-sm font-medium ${warn.level === "danger" ? "bg-red-50 text-red-700" : "bg-amber-50 text-amber-800"}`}>
          ⚠ {warn.text}. Назначьте преподавателя в настройках группы справа.
        </p>
      )}
      {over && (
        <p className="mb-4 rounded-xl bg-red-50 px-4 py-3 text-sm font-medium text-red-700">
          Группа переполнена: {active.length} студентов, а аудитория «{group.room.name}» вмещает {group.room.capacity}. Новые записи закрыты.
        </p>
      )}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_400px]">
        <div className="flex flex-col gap-6">
          <Card title={`Студенты · ${active.length} из ${group.room.capacity}`}>
            {active.length === 0 ? (
              <p className="text-sm text-gray-400">В группе пока никого</p>
            ) : (
              <ul className="divide-y divide-gray-100 text-sm">
                {active.map((m) => {
                  const b = balances.get(m.studentId)!;
                  const short = b.theory.available < 0;
                  return (
                    <li key={m.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5">
                      <div>
                        <Link href={`/dashboard/students/${m.studentId}`} className="font-medium hover:underline">{m.student.name}</Link>
                        <p className="text-xs text-gray-500">с {fmtDate(m.joinedAt)} · {m.student.phone ?? "без телефона"}</p>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="text-xs text-gray-500">теория: осталось {b.theory.remaining}</span>
                        {short && <Badge tone="amber">не хватает {-b.theory.available}</Badge>}
                        <ActionForm action={removeStudentFromGroup}>
                          <input type="hidden" name="membershipId" value={m.id} />
                          <ConfirmButton>Убрать</ConfirmButton>
                        </ActionForm>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}

            {full ? (
              <p className="mt-4 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-800">
                Мест нет: аудитория «{group.room.name}» вмещает {group.room.capacity}. Чтобы добавить студентов, выберите аудиторию побольше в настройках группы.
              </p>
            ) : (
              <>
                <ActionForm action={addStudentToGroup} className="mt-4 flex flex-wrap items-end gap-2 border-t border-gray-100 pt-4">
                  <input type="hidden" name="groupId" value={group.id} />
                  <label className="flex min-w-60 flex-1 flex-col gap-1 text-sm">
                    <span className="font-medium text-gray-700">Добавить студента</span>
                    <Select
                      name="studentId"
                      required
                      defaultValue=""
                      options={[
                        { value: "", label: "— выберите —" },
                        ...candidates.map((s) => ({ value: s.id, label: `${s.name}${s.memberships[0] ? ` (сейчас в «${s.memberships[0].group.name}»)` : ""}` })),
                      ]}
                    />
                  </label>
                  <SubmitButton>Добавить</SubmitButton>
                </ActionForm>
                <p className="mt-2 text-xs text-gray-500">
                  Студент записывается на оставшиеся {remainingLessons} занятий. Если он в другой группе — будет переведён.
                </p>
              </>
            )}

            {former.length > 0 && (
              <div className="mt-4 border-t border-gray-100 pt-3">
                <p className="mb-1 text-xs font-medium uppercase tracking-wide text-gray-400">Выбывшие</p>
                <ul className="text-sm text-gray-500">
                  {former.map((m) => (
                    <li key={m.id}>
                      <Link href={`/dashboard/students/${m.studentId}`} className="hover:underline">{m.student.name}</Link> · {fmtDate(m.joinedAt)} — {fmtDate(m.leftAt!)}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </Card>

          <Card title={`Программа · ${group.lessons.length} занятий`}>
            <ol className="divide-y divide-gray-100 text-sm">
              {group.lessons.map((l) => {
                const past = l.endsAt <= now;
                const awaiting = past && l.status === "SCHEDULED" && !l.cardSubmittedAt;
                const cancelled = l.status === "CANCELLED";
                return (
                  <li key={l.id} className={`flex flex-wrap items-center justify-between gap-2 py-2 ${past ? "text-gray-400" : ""}`}>
                    <span className="flex items-center gap-3">
                      <span className="w-7 text-right font-mono text-xs text-gray-400">{l.number}</span>
                      <Link href={`/dashboard/lessons/${l.id}`} className={`hover:underline ${cancelled ? "line-through" : ""}`}>
                        {fmtRange(l.startsAt, l.endsAt)}
                      </Link>
                    </span>
                    <span className="flex items-center gap-2 text-xs">
                      {(l.teacherId !== group.teacherId || l.roomId !== group.roomId) && (
                        <span className="text-gray-500">{l.teacher?.name ?? "без преподавателя"} · {l.room?.name}</span>
                      )}
                      <span className="text-gray-400">{l._count.attendances} чел.</span>
                      {cancelled ? <Badge tone="red">отменено</Badge> : l.cardSubmittedAt ? <Badge tone="green">проведено</Badge> : awaiting ? <Badge tone="amber">ждёт карточку</Badge> : null}
                    </span>
                  </li>
                );
              })}
            </ol>
          </Card>
        </div>

        <Card title="Настройки группы" className="h-fit">
          <ActionForm action={updateGroup}>
            <input type="hidden" name="id" value={group.id} />
            <Field label="Название"><input name="name" defaultValue={group.name} required className={inputCls} /></Field>
            <SelectField label="Преподаватель" name="teacherId" options={teachers} value={group.teacherId} required={false} placeholder="— не назначен —" />
            <RoomField rooms={rooms} value={group.roomId} />
            <p className="text-xs text-gray-500">Смена преподавателя или аудитории применяется ко всем будущим занятиям (с проверкой занятости).</p>
            <div><SubmitButton>Сохранить</SubmitButton></div>
          </ActionForm>
          <ActionForm action={deleteGroup} className="mt-5 border-t border-gray-100 pt-4">
            <input type="hidden" name="id" value={group.id} />
            <div><ConfirmButton>Удалить группу</ConfirmButton></div>
          </ActionForm>
        </Card>
      </div>
    </>
  );
}
