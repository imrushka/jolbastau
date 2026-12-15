import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { branchFilter, canManageBranch, requireSection } from "@/lib/lms/access";
import { hours, monthRange, workload } from "@/lib/lms/payroll";
import { fmtDateTime, fmtMoney, fmtRange, timeToMinutes, WEEKDAY_SHORT } from "@/lib/lms/time";
import { addAvailability, deleteAvailability } from "../../_actions/roster";
import { deleteTeacher, updateTeacher } from "../../_actions/teachers";
import { TimeInput } from "../../_ui/controls";
import { ActionForm, ConfirmButton, SubmitButton } from "../../_ui/form";
import { SelectField } from "../../_ui/pickers";
import { Badge, Card, Field, LESSON_TYPE_LABEL, LESSON_TYPE_TONE, PageHeader, Stat } from "../../_ui/ui";
import { WeekdayPicker } from "../../branches/fields";
import { TeacherFields } from "../fields";

export default async function TeacherPage({ params, searchParams }: PageProps<"/dashboard/teachers/[id]">) {
  const { id } = await params;
  const sp = await searchParams;
  const viewer = await requireSection("teachers");
  const month = monthRange(typeof sp.month === "string" ? sp.month : undefined);

  const teacher = await prisma.teacher.findUnique({
    where: { id },
    include: {
      user: { select: { email: true } },
      groups: { include: { branch: true }, orderBy: { firstLessonAt: "desc" } },
      availability: { include: { branch: true }, orderBy: [{ weekday: "asc" }, { startTime: "asc" }] },
    },
  });
  if (!teacher) notFound();

  const now = new Date();
  const [conducted, pending, branches] = await Promise.all([
    prisma.lesson.findMany({
      where: { teacherId: teacher.id, status: "SCHEDULED", cardSubmittedAt: { not: null }, startsAt: { gte: month.from, lt: month.to } },
      include: { group: true, branch: true, attendances: { include: { student: true } } },
      orderBy: { startsAt: "desc" },
    }),
    prisma.lesson.findMany({
      where: { teacherId: teacher.id, status: "SCHEDULED", cardSubmittedAt: null, endsAt: { lte: now }, type: { not: "TRIAL" } },
      include: { group: true, attendances: { include: { student: true } } },
      orderBy: { startsAt: "asc" },
    }),
    prisma.branch.findMany({ where: { online: false, autodrom: false, ...(branchFilter(viewer).branchId ? { id: viewer.branchId! } : {}) }, orderBy: { name: "asc" } }),
  ]);
  const w = (await workload(month.from, month.to, [teacher.id])).get(teacher.id) ?? { minutes: 0, lessons: 0, pay: 0 };
  const isAdmin = viewer.role === "ADMIN";
  const canRoster = isAdmin || viewer.role === "BRANCH_MANAGER";

  return (
    <>
      <PageHeader
        title={teacher.name}
        subtitle={teacher.phone ?? undefined}
        actions={<Link href={`/dashboard/schedule?teacher=${teacher.id}&branch=all`} className="text-sm text-gray-600 hover:underline">Расписание преподавателя →</Link>}
      />

      <div className="mb-3 flex items-center gap-2 text-sm text-gray-600">
        <Link href={`?month=${month.prev}`} className="rounded border border-gray-300 px-2 hover:bg-gray-50">‹</Link>
        <span className="font-medium capitalize">{month.label}</span>
        <Link href={`?month=${month.next}`} className="rounded border border-gray-300 px-2 hover:bg-gray-50">›</Link>
      </div>
      <div className="mb-6 grid gap-4 sm:grid-cols-4">
        <Stat label="Ставка в час (текущая)" value={fmtMoney(teacher.hourlyRate)} />
        <Stat label="Проведено занятий" value={w.lessons} />
        <Stat label="Часов" value={hours(w.minutes)} />
        {isAdmin && <Stat label="К оплате" value={fmtMoney(w.pay)} hint="Длительность × ставка на момент сдачи карточки" />}
      </div>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_420px]">
        <div className="flex flex-col gap-6">
          {pending.length > 0 && (
            <Card title={`Не сдано карточек: ${pending.length}`}>
              <p className="mb-3 text-sm text-amber-800">Эти занятия закончились, но карточка посещаемости не сдана — они не оплачиваются, пока её не сдадут.</p>
              <ul className="divide-y divide-gray-100 text-sm">
                {pending.map((l) => (
                  <li key={l.id} className="flex items-center justify-between py-2">
                    <Link href={`/dashboard/lessons/${l.id}`} className="font-medium hover:underline">{fmtRange(l.startsAt, l.endsAt)}</Link>
                    <span className="text-gray-500">{l.group?.name ?? l.attendances[0]?.student.name}</span>
                  </li>
                ))}
              </ul>
            </Card>
          )}

          <Card title={`Журнал проведённых занятий · ${month.label}`}>
            {conducted.length === 0 ? (
              <p className="text-sm text-gray-400">В этом месяце проведённых занятий нет</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="text-xs uppercase tracking-wide text-gray-500">
                    <tr>
                      <th className="py-2 pr-3 font-medium">Когда</th>
                      <th className="py-2 pr-3 font-medium">Занятие</th>
                      <th className="py-2 pr-3 font-medium">Был / всего</th>
                      <th className="py-2 pr-3 font-medium">Мин</th>
                      {isAdmin && <th className="py-2 pr-3 font-medium">Ставка</th>}
                      {isAdmin && <th className="py-2 font-medium">Сумма</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {conducted.map((l) => (
                      <tr key={l.id}>
                        <td className="whitespace-nowrap py-2 pr-3">
                          <Link href={`/dashboard/lessons/${l.id}`} className="hover:underline">{fmtRange(l.startsAt, l.endsAt)}</Link>
                        </td>
                        <td className="py-2 pr-3">
                          <span className="mr-2"><Badge tone={LESSON_TYPE_TONE[l.type]}>{LESSON_TYPE_LABEL[l.type]}</Badge></span>
                          {l.group?.name ?? l.attendances[0]?.student.name} <span className="text-gray-400">· {l.branch.name}</span>
                        </td>
                        <td className="py-2 pr-3">{l.attendances.filter((a) => a.status === "PRESENT").length}/{l.attendances.length}</td>
                        <td className="py-2 pr-3">{l.paidMinutes}</td>
                        {isAdmin && <td className="py-2 pr-3">{fmtMoney(l.paidRate ?? 0)}</td>}
                        {isAdmin && <td className="py-2 font-medium">{fmtMoney(Math.round(((l.paidMinutes ?? 0) * (l.paidRate ?? 0)) / 60))}</td>}
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p className="mt-3 text-xs text-gray-400">Карточка последнего занятия сдана {fmtDateTime(conducted[0].cardSubmittedAt!)}</p>
              </div>
            )}
          </Card>
        </div>

        <div className="flex flex-col gap-6">
          <Card title="График для пробных (ростер)">
            <p className="mb-3 text-sm text-gray-500">В эти окна преподаватель принимает пробные занятия. Очередь между преподавателями и свободное время — в разделе «Пробные» → «График и свободное время».</p>
            {teacher.availability.length === 0 ? (
              <p className="text-sm text-gray-400">График не задан</p>
            ) : (
              <ul className="divide-y divide-gray-100 text-sm">
                {teacher.availability.map((a) => (
                  <li key={a.id} className="flex items-center justify-between gap-2 py-1.5">
                    <span>
                      <span className="inline-block w-8 font-medium">{WEEKDAY_SHORT[a.weekday - 1]}</span>
                      {a.startTime}–{a.endTime}
                      <span className="text-gray-400"> · {a.branch.name} · {((timeToMinutes(a.endTime) - timeToMinutes(a.startTime)) / 60).toLocaleString("ru-RU")} ч</span>
                    </span>
                    {canRoster && canManageBranch(viewer, a.branchId) && (
                      <ActionForm action={deleteAvailability}>
                        <input type="hidden" name="id" value={a.id} />
                        <button className="text-xs text-gray-400 hover:text-red-600" aria-label="Удалить окно">✕</button>
                      </ActionForm>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {canRoster && (
              <ActionForm action={addAvailability} className="mt-4 flex flex-col gap-3 border-t border-gray-100 pt-4" resetOnSuccess>
                <input type="hidden" name="teacherId" value={teacher.id} />
                <SelectField label="Филиал" name="branchId" options={branches} value={branches.length === 1 ? branches[0].id : undefined} />
                <WeekdayPicker name="weekdays" label="Дни" selected={[]} />
                <div className="grid grid-cols-2 gap-3">
                  <Field label="С"><TimeInput name="startTime" required defaultValue="10:00" /></Field>
                  <Field label="До"><TimeInput name="endTime" required defaultValue="18:00" /></Field>
                </div>
                <div><SubmitButton variant="secondary">Добавить окно</SubmitButton></div>
              </ActionForm>
            )}
          </Card>

          <Card title="Группы">
            {teacher.groups.length === 0 ? (
              <p className="text-sm text-gray-400">Нет групп</p>
            ) : (
              <ul className="divide-y divide-gray-100 text-sm">
                {teacher.groups.map((g) => (
                  <li key={g.id} className="flex justify-between py-2">
                    <Link href={`/dashboard/groups/${g.id}`} className="font-medium hover:underline">{g.name}</Link>
                    <span className="text-gray-500">{g.branch.name}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          {isAdmin && (
            <Card title="Данные">
              <ActionForm action={updateTeacher}>
                <input type="hidden" name="id" value={teacher.id} />
                <TeacherFields t={teacher} email={teacher.user?.email} />
                <p className="text-xs text-gray-500">Новая ставка применяется к занятиям, карточки которых будут сданы после изменения.</p>
                <div><SubmitButton>Сохранить</SubmitButton></div>
              </ActionForm>
              <ActionForm action={deleteTeacher} className="mt-4">
                <input type="hidden" name="id" value={teacher.id} />
                <div><ConfirmButton>Удалить преподавателя</ConfirmButton></div>
              </ActionForm>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
