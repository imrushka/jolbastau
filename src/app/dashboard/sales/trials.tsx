import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { branchFilter, type Viewer } from "@/lib/lms/access";
import { trialHeatmap, weekDays } from "@/lib/lms/availability";
import { trialAvailability } from "@/lib/lms/booking";
import { TRIAL_MINUTES } from "@/lib/lms/schedule";
import { addDays, fmtRange, localParts, minutesToTime, parseLocal, SLOT_MIN, startOfWeek, timeToMinutes, todayLocal, WEEKDAY_SHORT } from "@/lib/lms/time";
import { createTrial, setLessonStatus } from "../_actions/lessons";
import { ActionForm, AutoSubmitSelect, SubmitButton } from "../_ui/form";
import { StudentPicker } from "../_ui/pickers";
import { Badge, Card, Field, inputCls, PageHeader, Stat, Table, Td } from "../_ui/ui";

const HEAT = ["", "bg-emerald-100 text-emerald-900", "bg-emerald-300 text-emerald-950", "bg-emerald-500 text-white"];

export async function Trials({
  viewer,
  tabs,
  branchParam,
  dateParam,
  slotParam,
  studentParam,
}: {
  viewer: Viewer;
  tabs: React.ReactNode;
  branchParam: string;
  dateParam: string;
  slotParam: string;
  /** Preselected student, when coming from a lead. */
  studentParam: string;
}) {
  const scope = branchFilter(viewer);
  const branches = await prisma.branch.findMany({ where: { online: false, ...(scope.branchId ? { id: scope.branchId } : {}) }, orderBy: { name: "asc" } });
  const branch = branches.find((b) => b.id === branchParam) ?? branches[0];
  const now = new Date();
  const today = todayLocal(now);
  const anchor = /^\d{4}-\d{2}-\d{2}$/.test(dateParam) ? dateParam : today;
  const monday = startOfWeek(anchor);
  const days = weekDays(monday);
  const weekFrom = parseLocal(monday, "00:00");
  const weekTo = parseLocal(addDays(monday, 7), "00:00");
  const since = new Date(now.getTime() - 30 * 24 * 3600_000);

  if (!branch) {
    return (
      <>
        <PageHeader title="Продажи" />
        {tabs}
        <p className="rounded-2xl border border-gray-200 bg-white p-10 text-center text-gray-500">Сначала создайте филиал.</p>
      </>
    );
  }

  // Everything the heatmap needs, read fresh on every request.
  const [rooms, roster, trials, students] = await Promise.all([
    prisma.room.findMany({ where: { branchId: branch.id }, orderBy: [{ trialPriority: "asc" }, { name: "asc" }] }),
    prisma.teacherAvailability.findMany({ where: { branchId: branch.id, teacher: { active: true } }, include: { teacher: { select: { name: true } } } }),
    prisma.lesson.findMany({
      where: { type: "TRIAL", branchId: branch.id, startsAt: { gte: since } },
      include: { teacher: true, room: true, attendances: { include: { student: { include: { _count: { select: { sales: true } } } } } } },
      orderBy: { startsAt: "desc" },
    }),
    prisma.student.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
  ]);
  const trialRooms = rooms.filter((r) => r.trialPriority != null);
  const rosterTeacherIds = [...new Set(roster.map((r) => r.teacherId))];
  const busy = await prisma.lesson.findMany({
    where: {
      status: "SCHEDULED",
      startsAt: { lt: weekTo },
      endsAt: { gt: weekFrom },
      OR: [{ roomId: { in: trialRooms.map((r) => r.id) } }, { teacherId: { in: rosterTeacherIds } }],
    },
    select: { teacherId: true, roomId: true, startsAt: true, endsAt: true },
  });
  const heat = trialHeatmap({
    days,
    branch,
    roster,
    rooms: trialRooms.map((r) => ({ id: r.id, trialPriority: r.trialPriority! })),
    busy,
    now,
  });
  const open = timeToMinutes(branch.opensAt);
  const close = timeToMinutes(branch.closesAt);
  const rows: number[] = [];
  for (let m = open; m + TRIAL_MINUTES <= close; m += SLOT_MIN) rows.push(m);
  const visibleDays = days.filter((d) => branch.workDays.includes(localParts(parseLocal(d, "12:00")).weekday));
  const weekTotal = [...heat.values()].reduce((sum, row) => sum + [...row.values()].reduce((a, c) => a + c.count, 0), 0);

  // Picked tile → who exactly is free then.
  const slotMatch = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})$/.exec(slotParam);
  const picked = slotMatch ? { date: slotMatch[1], time: slotMatch[2] } : null;
  let pickedAvail: { teacherIds: string[]; roomIds: string[] } | null = null;
  if (picked) {
    const startsAt = parseLocal(picked.date, picked.time);
    pickedAvail = await trialAvailability(branch.id, { startsAt, endsAt: new Date(startsAt.getTime() + TRIAL_MINUTES * 60_000) });
  }
  const teacherName = new Map(roster.map((r) => [r.teacherId, r.teacher.name]));
  const roomName = new Map(rooms.map((r) => [r.id, r.name]));

  const href = (patch: Record<string, string>) => {
    const p = new URLSearchParams({ tab: "trials", branch: branch.id, date: anchor, ...(studentParam ? { student: studentParam } : {}), ...patch });
    return `/dashboard/sales?${p.toString()}`;
  };

  const upcoming = trials.filter((t) => t.endsAt > now).reverse();
  const past = trials.filter((t) => t.endsAt <= now);
  const converted = past.filter((t) => (t.attendances[0]?.student._count.sales ?? 0) > 0).length;

  return (
    <>
      <PageHeader title="Продажи" subtitle="Пробное занятие — 30 минут, один преподаватель и один студент" />
      {tabs}

      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <Stat label="Свободных мест на пробное · неделя" value={weekTotal} hint={branch.name} />
        <Stat label="Пробных впереди" value={upcoming.filter((t) => t.status === "SCHEDULED").length} />
        <Stat label="Купили после пробного (30 дн.)" value={converted} hint={past.length ? `${Math.round((converted / past.length) * 100)}% конверсия` : undefined} />
      </div>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
        <Card
          title="Когда можно записать на пробное"
          actions={
            <div className="flex flex-wrap items-center gap-2">
              {branches.length > 1 && (
                <form method="get" action="/dashboard/sales">
                  <input type="hidden" name="tab" value="trials" />
                  <input type="hidden" name="date" value={anchor} />
                  <AutoSubmitSelect name="branch" defaultValue={branch.id} className="rounded-lg border border-gray-300 bg-white px-2 py-1 text-sm">
                    {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                  </AutoSubmitSelect>
                </form>
              )}
              <Link href={href({ date: addDays(monday, -7) })} className="rounded-lg border border-gray-300 px-2.5 py-1 text-sm hover:bg-gray-50">‹</Link>
              <Link href={href({ date: today })} className="rounded-lg border border-gray-300 px-2.5 py-1 text-sm hover:bg-gray-50">Эта неделя</Link>
              <Link href={href({ date: addDays(monday, 7) })} className="rounded-lg border border-gray-300 px-2.5 py-1 text-sm hover:bg-gray-50">›</Link>
            </div>
          }
        >
          {trialRooms.length === 0 || roster.length === 0 ? (
            <div className="rounded-xl bg-amber-50 p-4 text-sm text-amber-900">
              {trialRooms.length === 0 && <p>В филиале нет аудиторий для пробных — добавьте их в список «Где проводить пробные занятия» в <Link href={`/dashboard/branches/${branch.id}`} className="underline">настройках филиала</Link>.</p>}
              {roster.length === 0 && <p>Ни у одного преподавателя нет графика в этом филиале — добавьте окна в карточке <Link href="/dashboard/teachers" className="underline">преподавателя</Link>.</p>}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-separate border-spacing-1 text-center text-xs">
                <thead>
                  <tr>
                    <th className="w-14" />
                    {visibleDays.map((d) => (
                      <th key={d} className={`rounded-md px-1 py-1.5 font-semibold ${d === today ? "bg-gray-900 text-white" : "text-gray-700"}`}>
                        {WEEKDAY_SHORT[localParts(parseLocal(d, "12:00")).weekday - 1]} {Number(d.slice(8))}.{d.slice(5, 7)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((m) => (
                    <tr key={m}>
                      <td className={`pr-1 text-right ${m % 60 === 0 ? "font-medium text-gray-600" : "text-gray-300"}`}>{minutesToTime(m)}</td>
                      {visibleDays.map((d) => {
                        const cell = heat.get(d)?.get(m);
                        const slot = `${d}T${minutesToTime(m)}`;
                        if (!cell) return <td key={d} className={`h-7 rounded-md ${m % 60 === 0 ? "bg-gray-50" : ""}`} />;
                        const isPicked = slot === slotParam;
                        return (
                          <td key={d} className="h-7 p-0">
                            <Link
                              href={href({ slot }) + "#book"}
                              title={`${cell.count} мест · ${cell.teacherIds.map((t) => teacherName.get(t)).join(", ")}`}
                              className={`flex h-7 items-center justify-center rounded-md font-semibold transition-transform hover:scale-105 ${HEAT[Math.min(cell.count, 3)]} ${isPicked ? "ring-2 ring-gray-900" : ""}`}
                            >
                              {cell.count}
                            </Link>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="mt-3 text-xs text-gray-500">
                Число — сколько пробных ещё можно поставить на это время: свободные преподаватели по графику × свободные аудитории для пробных.
                Пустая клетка — записать нельзя. Нажмите на клетку, чтобы записать.
              </p>
            </div>
          )}
        </Card>

        <Card title="Записать на пробное" className="h-fit">
          <div id="book" />
          <ActionForm action={createTrial} resetOnSuccess>
            <input type="hidden" name="branchId" value={branch.id} />
            <StudentPicker students={students} value={students.some((s) => s.id === studentParam) ? studentParam : null} />
            {picked && pickedAvail ? (
              <>
                <input type="hidden" name="date" value={picked.date} />
                <input type="hidden" name="time" value={picked.time} />
                <div className="rounded-xl border border-gray-200 px-4 py-3 text-sm">
                  <p className="font-medium">{fmtRange(parseLocal(picked.date, picked.time), new Date(parseLocal(picked.date, picked.time).getTime() + TRIAL_MINUTES * 60_000))}</p>
                  <p className="text-gray-500">
                    {branch.name} · аудитория: {pickedAvail.roomIds[0] ? `${roomName.get(pickedAvail.roomIds[0])} (первая свободная из списка)` : "нет свободных"}
                  </p>
                  <Link href={href({})} className="text-xs text-gray-500 underline">Выбрать другое время</Link>
                </div>
                <Field label="Преподаватель">
                  <select name="teacherId" defaultValue="" className={inputCls}>
                    <option value="">Любой свободный (наименее загруженный)</option>
                    {pickedAvail.teacherIds.map((t) => <option key={t} value={t}>{teacherName.get(t)}</option>)}
                  </select>
                </Field>
                {pickedAvail.teacherIds.length === 0 && <p className="text-sm text-amber-700">Это время уже занято — выберите другую клетку.</p>}
              </>
            ) : (
              <>
                <p className="text-sm text-gray-500">Выберите клетку в таблице слева или укажите время вручную:</p>
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Дата"><input type="date" name="date" required defaultValue={addDays(today, 1)} className={inputCls} /></Field>
                  <Field label="Начало"><input type="time" name="time" required step={1800} defaultValue="12:00" className={inputCls} /></Field>
                </div>
                <Field label="Преподаватель">
                  <select name="teacherId" defaultValue="" className={inputCls}>
                    <option value="">Любой свободный</option>
                    {rosterTeacherIds.map((t) => <option key={t} value={t}>{teacherName.get(t)}</option>)}
                  </select>
                </Field>
              </>
            )}
            <Field label="Комментарий"><input name="notes" className={inputCls} /></Field>
            <p className="text-xs text-gray-500">Система проверит график преподавателя, свободную аудиторию для пробных, часы работы филиала и занятость студента.</p>
            <div><SubmitButton>Записать на 30 минут</SubmitButton></div>
          </ActionForm>
        </Card>
      </div>

      <div className="mt-6 flex flex-col gap-6">
        <TrialTable title="Запланированные" rows={upcoming} now={now} />
        <TrialTable title="Прошедшие (30 дней)" rows={past} now={now} />
      </div>
    </>
  );
}

type TrialRow = {
  id: string;
  status: string;
  startsAt: Date;
  endsAt: Date;
  cardSubmittedAt: Date | null;
  teacher: { name: string } | null;
  room: { name: string } | null;
  attendances: { status: string; studentId: string; student: { name: string; phone: string | null; _count: { sales: number } } }[];
};

function TrialTable({ title, rows, now }: { title: string; rows: TrialRow[]; now: Date }) {
  return (
    <div>
      <h2 className="mb-2 text-sm font-semibold text-gray-700">{title}</h2>
      <Table head={["Время", "Студент", "Преподаватель", "Аудитория", "Посещение", "Продажа", ""]} empty="Пока нет">
        {rows.map((t) => {
          const a = t.attendances[0];
          const bought = (a?.student._count.sales ?? 0) > 0;
          const cancelled = t.status === "CANCELLED";
          return (
            <tr key={t.id} className={`hover:bg-gray-50 ${cancelled ? "opacity-50" : ""}`}>
              <Td className="whitespace-nowrap">
                <Link href={`/dashboard/lessons/${t.id}`} className="hover:underline">{fmtRange(t.startsAt, t.endsAt)}</Link>
              </Td>
              <Td>
                {a ? <Link href={`/dashboard/students/${a.studentId}`} className="font-medium hover:underline">{a.student.name}</Link> : "—"}
                {a?.student.phone && <p className="whitespace-nowrap text-xs text-gray-400">{a.student.phone}</p>}
              </Td>
              <Td className="text-gray-600">{t.teacher?.name ?? "—"}</Td>
              <Td className="text-gray-600">{t.room?.name ?? "—"}</Td>
              <Td>
                {cancelled ? (
                  <Badge tone="red">отменено</Badge>
                ) : t.endsAt > now ? (
                  <Badge>впереди</Badge>
                ) : !t.cardSubmittedAt ? (
                  <Badge tone="amber">ждёт отметки</Badge>
                ) : a?.status === "PRESENT" ? (
                  <Badge tone="green">был</Badge>
                ) : (
                  <Badge tone="red">не пришёл</Badge>
                )}
              </Td>
              <Td>
                {bought ? (
                  <Badge tone="green">купил</Badge>
                ) : a ? (
                  <Link href={`/dashboard/sales/new?student=${a.studentId}`} className="text-xs font-medium text-gray-900 underline">Оформить продажу</Link>
                ) : null}
              </Td>
              <Td>
                {!t.cardSubmittedAt && t.endsAt > now && (
                  <ActionForm action={setLessonStatus}>
                    <input type="hidden" name="id" value={t.id} />
                    <input type="hidden" name="status" value={cancelled ? "SCHEDULED" : "CANCELLED"} />
                    <SubmitButton variant="secondary" size="sm">{cancelled ? "Вернуть" : "Отменить"}</SubmitButton>
                  </ActionForm>
                )}
              </Td>
            </tr>
          );
        })}
      </Table>
    </div>
  );
}
