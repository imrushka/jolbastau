import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { canManageBranch, requireSection } from "@/lib/lms/access";
import { getBalances } from "@/lib/lms/queries";
import { courseHours, teacherWarning } from "@/lib/lms/schedule";
import { addDays, fmtDate, fmtDateTime, fmtHours, fmtRange, localParts, minutesBetween, SLOT_MIN, todayLocal } from "@/lib/lms/time";
import { addGroupLesson, addStudentToGroup, deleteGroup, removeStudentFromGroup, updateGroup } from "../../_actions/groups";
import { DateInput, Select, TimeInput } from "../../_ui/controls";
import { ActionForm, ConfirmButton, SubmitButton } from "../../_ui/form";
import { RoomField, SelectField } from "../../_ui/pickers";
import { Badge, Card, inputCls, LinkButton, PageHeader } from "../../_ui/ui";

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
      changes: { include: { author: { select: { name: true } } }, orderBy: { createdAt: "desc" }, take: 12 },
    },
  });
  if (!group) notFound();
  if (!canManageBranch(viewer, group.branchId)) redirect("/dashboard/groups");

  const active = group.memberships.filter((m) => !m.leftAt);
  const former = group.memberships.filter((m) => m.leftAt);
  const balances = await getBalances(active.map((m) => m.studentId));
  const now = new Date();
  const ahead = group.lessons.filter((l) => l.startsAt > now && l.status === "SCHEDULED");
  const aheadMinutes = ahead.reduce((n, l) => n + minutesBetween(l.startsAt, l.endsAt), 0);
  const hours = courseHours(group.totalMinutes, group.lessons);
  const live = group.lessons.filter((l) => l.status === "SCHEDULED");
  const lastLive = live.at(-1);
  // A new lesson is suggested a week after the last one, same time, as long as the hours allow.
  const suggest = lastLive
    ? { date: addDays(localParts(lastLive.startsAt).date, 7), time: localParts(lastLive.startsAt).time, minutes: Math.min(minutesBetween(lastLive.startsAt, lastLive.endsAt), Math.max(SLOT_MIN, hours.unplaced)) }
    : { date: addDays(todayLocal(), 1), time: "19:00", minutes: Math.min(120, Math.max(SLOT_MIN, hours.unplaced)) };
  if (suggest.date <= todayLocal()) suggest.date = addDays(todayLocal(), 1);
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
        subtitle={`${group.branch.name} · ${group.room.name} · ${group.teacher?.name ?? "преподаватель не назначен"} · курс ${fmtHours(group.totalMinutes)}, занятий: ${live.length}`}
        actions={
          <>
            <LinkButton href={`/dashboard/schedule?branch=${group.branchId}&group=${group.id}&date=${localParts((ahead[0] ?? lastLive ?? { startsAt: now }).startsAt).date}`} variant="secondary">В расписании</LinkButton>
            <LinkButton href={`/dashboard/groups/${group.id}/schedule`}>Изменить расписание</LinkButton>
          </>
        }
      />

      {/* The course in hours: everything here is summed from the lessons below. */}
      <div className="mb-4 rounded-2xl border border-gray-200 bg-white p-5">
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          {([["Курс", hours.total, ""], ["Проведено", hours.conducted, "text-emerald-700"], ["В расписании", hours.planned, ""], ["Не расставлено", hours.unplaced, hours.unplaced > 0 ? "text-amber-700" : hours.unplaced < 0 ? "text-red-600" : "text-gray-400"]] as const).map(([label, v, cls]) => (
            <div key={label}>
              <p className="text-xs font-medium uppercase tracking-wide text-gray-500">{label}</p>
              <p className={`mt-1 text-xl font-semibold ${cls}`}>{fmtHours(v)}</p>
            </div>
          ))}
        </div>
        <div className="mt-3 flex h-1.5 overflow-hidden rounded-full bg-gray-100">
          <div className="h-full bg-emerald-500" style={{ width: `${(hours.conducted / hours.total) * 100}%` }} />
          <div className="h-full bg-gray-900" style={{ width: `${(Math.max(0, hours.planned) / hours.total) * 100}%` }} />
        </div>
        {hours.unplaced > 0 && <p className="mt-2 text-xs text-amber-700">Часть курса не стоит в расписании — добавьте занятие ниже или нажмите «Изменить расписание».</p>}
        {hours.unplaced < 0 && <p className="mt-2 text-xs text-red-600">В расписании на {fmtHours(-hours.unplaced)} больше, чем часов в курсе — уберите лишнее занятие.</p>}
      </div>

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
                        <span className="text-xs text-gray-500">теория: осталось {fmtHours(b.theory.remaining)}</span>
                        {short && <Badge tone="amber">не хватает {fmtHours(-b.theory.available)}</Badge>}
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
                  Студент записывается на оставшиеся занятия: {ahead.length}, это {fmtHours(aheadMinutes)}. Если он в другой группе — будет переведён.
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

          <Card title={`Занятия курса · ${live.length}`}>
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
                      <span className="text-gray-500">{fmtHours(minutesBetween(l.startsAt, l.endsAt))}</span>
                      <span className="text-gray-400">{l._count.attendances} чел.</span>
                      {cancelled ? <Badge tone="red">отменено</Badge> : l.cardSubmittedAt ? <Badge tone="green">проведено</Badge> : awaiting ? <Badge tone="amber">ждёт карточку</Badge> : null}
                    </span>
                  </li>
                );
              })}
            </ol>
            {hours.unplaced >= SLOT_MIN && (
              <ActionForm action={addGroupLesson} className="mt-4 flex flex-wrap items-end gap-2 border-t border-gray-100 pt-4">
                <input type="hidden" name="groupId" value={group.id} />
                <label className="flex flex-col gap-1 text-sm"><span className="font-medium text-gray-700">Добавить занятие</span>
                  <DateInput name="date" required defaultValue={suggest.date} min={todayLocal()} className={`${inputCls} !w-48`} />
                </label>
                <label className="flex flex-col gap-1 text-sm"><span className="font-medium text-gray-700">Начало</span>
                  <TimeInput name="time" required defaultValue={suggest.time} className={`${inputCls} !w-28`} />
                </label>
                <label className="flex flex-col gap-1 text-sm"><span className="font-medium text-gray-700">Длится</span>
                  <Select
                    name="minutes"
                    defaultValue={String(suggest.minutes)}
                    search={false}
                    minWidth={104}
                    className={`${inputCls} !w-28`}
                    options={Array.from({ length: Math.min(16, Math.floor(hours.unplaced / SLOT_MIN)) }, (_, i) => ({ value: String((i + 1) * SLOT_MIN), label: fmtHours((i + 1) * SLOT_MIN) }))}
                  />
                </label>
                <SubmitButton variant="secondary">Добавить</SubmitButton>
                <p className="w-full text-xs text-gray-500">Из нерасставленных {fmtHours(hours.unplaced)}. Студенты группы записываются на занятие сразу.</p>
              </ActionForm>
            )}
          </Card>

          {group.changes.length > 0 && (
            <Card title="Изменения расписания">
              <ul className="divide-y divide-gray-100 text-sm">
                {group.changes.map((c) => (
                  <li key={c.id} className="py-2">
                    <p>{c.summary}</p>
                    <p className="text-xs text-gray-400">{fmtDateTime(c.createdAt)} · {c.author?.name ?? "—"}</p>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>

        <Card title="Настройки группы" className="h-fit">
          <ActionForm action={updateGroup}>
            <input type="hidden" name="id" value={group.id} />
            <SelectField label="Язык обучения" name="language" options={[{ id: "RU", name: "Русский" }, { id: "KK", name: "Казахский" }]} value={group.language} required={false} placeholder="— не указан —" hint={group.language ? "По нему клиентам подбирают группу" : "Не указан: группу предлагают клиентам с любым языком. Укажите, чтобы подбор был точным."} />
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
