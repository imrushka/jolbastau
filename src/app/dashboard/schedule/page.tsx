import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { requireSection } from "@/lib/lms/access";
import { addDays, localParts, minutesBetween, parseLocal, startOfWeek, timeToMinutes, todayLocal, WEEKDAY_SHORT } from "@/lib/lms/time";
import { DateInput, Select } from "../_ui/controls";
import { LinkButton, PageHeader, toOptions } from "../_ui/ui";
import { DayGrid, type GridBlock, type GridRow } from "./day-grid";

const selectCls = "w-44 rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm outline-none focus:border-gray-900";
const navCls = "rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-sm hover:bg-gray-50";

/** One day at a time: rooms down the left side, hours across. */
export default async function SchedulePage({ searchParams }: PageProps<"/dashboard/schedule">) {
  const viewer = await requireSection("schedule");
  const sp = await searchParams;
  const get = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : "");

  const isTeacher = viewer.role === "TEACHER";
  const branches = await prisma.branch.findMany({
    where: { online: false, autodrom: false, ...(viewer.role === "BRANCH_MANAGER" && viewer.branchId ? { id: viewer.branchId } : {}) },
    include: { rooms: { orderBy: { name: "asc" } } },
    orderBy: { name: "asc" },
  });

  const today = todayLocal();
  const day = /^\d{4}-\d{2}-\d{2}$/.test(get("date")) ? get("date") : today;
  const requestedBranch = get("branch");
  const branch =
    viewer.role === "BRANCH_MANAGER"
      ? branches[0]
      : branches.find((b) => b.id === requestedBranch) ?? (isTeacher || requestedBranch === "all" ? undefined : branches[0]);
  const teacherFilter = isTeacher ? viewer.teacherId ?? "none" : get("teacher");
  const groupHighlight = get("group");

  const [lessons, teachers] = await Promise.all([
    prisma.lesson.findMany({
      where: {
        startsAt: { gte: parseLocal(day, "00:00"), lt: parseLocal(addDays(day, 1), "00:00") },
        ...(branch ? { branchId: branch.id } : {}),
        ...(teacherFilter ? { teacherId: teacherFilter } : {}),
      },
      include: {
        teacher: { select: { name: true } },
        room: { select: { name: true } },
        group: { select: { name: true } },
        attendances: { select: { student: { select: { name: true } } } },
      },
      orderBy: { startsAt: "asc" },
    }),
    isTeacher ? Promise.resolve([]) : prisma.teacher.findMany({ where: { active: true }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
  ]);

  // Visible hours: the working hours of the branch(es), stretched to fit any lesson outside them.
  const shown = branch ? [branch] : branches;
  let startMin = Math.min(...shown.map((b) => timeToMinutes(b.opensAt)), 24 * 60);
  let endMin = Math.max(...shown.map((b) => timeToMinutes(b.closesAt)), 0);
  if (shown.length === 0) [startMin, endMin] = [8 * 60, 21 * 60];
  for (const l of lessons) {
    const st = localParts(l.startsAt).minutes;
    startMin = Math.min(startMin, st);
    endMin = Math.max(endMin, Math.min(st + (l.endsAt.getTime() - l.startsAt.getTime()) / 60_000, 24 * 60));
  }
  startMin = Math.floor(startMin / 60) * 60;
  endMin = Math.ceil(endMin / 60) * 60;
  const now = new Date();
  const nowMin = localParts(now).minutes;

  // Rows: the rooms. A teacher (or «все филиалы») sees only rooms that have something that day.
  const weekdayOfDay = (d: string) => localParts(parseLocal(d, "12:00")).weekday;
  const allRooms: GridRow[] = shown.flatMap((b) =>
    b.rooms.map((r) => ({
      key: r.id,
      title: r.name,
      sub: `${branch ? "" : `${b.name} · `}${r.capacity} мест`,
      branchId: b.id,
      trial: r.trialPriority !== null,
      hours: b.workDays.includes(weekdayOfDay(day)) ? ([timeToMinutes(b.opensAt), timeToMinutes(b.closesAt)] as [number, number]) : null,
    })),
  );
  const used = new Set(lessons.map((l) => l.roomId));
  const rows = isTeacher || !branch ? allRooms.filter((r) => used.has(r.key)) : allRooms;
  const known = new Set(allRooms.map((r) => r.key));
  const rowOf = (l: (typeof lessons)[number]) => (l.roomId && known.has(l.roomId) ? l.roomId : "none");
  // Lessons that take no room (driving outside, or a room that was deleted) get their own row — only when there are any.
  if (lessons.some((l) => rowOf(l) === "none")) rows.push({ key: "none", title: "Без аудитории", sub: "занятия вне аудиторий", branchId: null, trial: false, hours: [0, 24 * 60] });

  // What the grid draws. Whether a block may be dragged is decided here; whether a drop is allowed — by moveLesson.
  const canMove = (l: (typeof lessons)[number]) =>
    l.status !== "CANCELLED" && !l.cardSubmittedAt && l.startsAt > now && (viewer.role === "ADMIN" || viewer.role === "BRANCH_MANAGER" || (viewer.role === "SALES" && l.type === "TRIAL"));
  const blocks: GridBlock[] = lessons.map((l) => {
    const start = localParts(l.startsAt).minutes;
    const cancelled = l.status === "CANCELLED";
    const who = l.attendances[0]?.student.name ?? "—";
    return {
      id: l.id,
      rowKey: rowOf(l),
      branchId: l.branchId,
      start,
      end: Math.min(start + minutesBetween(l.startsAt, l.endsAt), 24 * 60),
      type: l.type,
      cancelled,
      title: l.type === "THEORY" ? `${l.group?.name ?? "Теория"}${l.number ? ` · №${l.number}` : ""}` : `${l.type === "TRIAL" ? "Пробное" : "Вождение"}: ${who}`,
      sub: [l.teacher?.name ?? "без преподавателя", l.type === "THEORY" && `${l.attendances.length} чел.`].filter(Boolean).join(" · "),
      short: l.type === "THEORY" ? `${l.group?.name ?? "Теория"}${l.number ? ` · №${l.number}` : ""}` : who,
      noTeacher: !l.teacher,
      // Ended lessons: ✓ card submitted (a trial: its outcome is marked), or «отметить» while that is still to do.
      card: cancelled || l.endsAt > now ? null : l.cardSubmittedAt || (l.type === "TRIAL" && l.noShowAt) ? "✓" : "отметить",
      dim: !!groupHighlight && l.groupId !== groupHighlight,
      movable: canMove(l),
      seen: { startsAt: l.startsAt.toISOString(), endsAt: l.endsAt.toISOString(), roomId: l.roomId },
    };
  });

  const qs = (patch: Record<string, string | null>) => {
    const p = new URLSearchParams();
    const base: Record<string, string> = { date: day };
    if (branch && viewer.role !== "BRANCH_MANAGER") base.branch = branch.id;
    else if (!branch && !isTeacher) base.branch = "all";
    if (teacherFilter && !isTeacher) base.teacher = teacherFilter;
    for (const [k, v] of Object.entries({ ...base, ...patch })) if (v) p.set(k, v);
    return `/dashboard/schedule?${p.toString()}`;
  };
  const week = Array.from({ length: 7 }, (_, i) => addDays(startOfWeek(day), i));
  const dayLabel = new Intl.DateTimeFormat("ru-RU", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${day}T12:00:00Z`));
  const closed = branch ? !branch.workDays.includes(weekdayOfDay(day)) : false;
  const canBook = viewer.role !== "TEACHER";

  return (
    <>
      <PageHeader
        title="Расписание"
        subtitle={isTeacher ? "Ваши занятия" : branch ? `${branch.name} · ${branch.address}` : "Все филиалы"}
        actions={
          canBook && (
            <>
              <LinkButton href="/dashboard/trials" variant="secondary">+ Пробное</LinkButton>
              {viewer.role !== "SALES" && <LinkButton href="/dashboard/groups/new">+ Группа</LinkButton>}
            </>
          )
        }
      />

      {/* Day controls */}
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-1">
          <Link href={qs({ date: addDays(day, -1) })} className={navCls} aria-label="Предыдущий день">‹</Link>
          <Link href={qs({ date: today })} className={navCls}>Сегодня</Link>
          <Link href={qs({ date: addDays(day, 1) })} className={navCls} aria-label="Следующий день">›</Link>
        </div>
        <div className="inline-flex rounded-xl bg-gray-100 p-1">
          {week.map((d) => (
            <Link
              key={d}
              href={qs({ date: d })}
              data-drop-date={d >= today ? d : undefined}
              className={`rounded-lg px-2.5 py-1 text-center text-sm font-medium data-[drop-hover]:bg-emerald-100 data-[drop-hover]:text-emerald-900 data-[drop-hover]:ring-2 data-[drop-hover]:ring-emerald-500 ${d === day ? "bg-white shadow-sm" : "text-gray-600 hover:text-gray-900"}`}
            >
              {WEEKDAY_SHORT[weekdayOfDay(d) - 1]} <span className={d === today ? "font-semibold text-red-600" : "text-gray-400"}>{Number(d.slice(8))}</span>
            </Link>
          ))}
        </div>
        <form method="get" action="/dashboard/schedule" className="flex items-center gap-2">
          {branch && viewer.role !== "BRANCH_MANAGER" && <input type="hidden" name="branch" value={branch.id} />}
          {!branch && !isTeacher && <input type="hidden" name="branch" value="all" />}
          {teacherFilter && !isTeacher && <input type="hidden" name="teacher" value={teacherFilter} />}
          <DateInput name="date" defaultValue={day} autoSubmit required aria-label="Выбрать дату" className="w-44 rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-sm outline-none focus:border-gray-900" />
        </form>

        {!isTeacher && (
          <form method="get" action="/dashboard/schedule" className="ml-auto flex flex-wrap items-center gap-2">
            <input type="hidden" name="date" value={day} />
            {viewer.role !== "BRANCH_MANAGER" && (
              <Select name="branch" defaultValue={branch?.id ?? "all"} autoSubmit className={selectCls} aria-label="Филиал" options={[{ value: "all", label: "Все филиалы" }, ...toOptions(branches)]} />
            )}
            <Select name="teacher" defaultValue={teacherFilter} autoSubmit className={selectCls} aria-label="Преподаватель" options={[{ value: "", label: "Все преподаватели" }, ...toOptions(teachers)]} />
          </form>
        )}
      </div>
      <p className="mb-3 text-sm font-medium text-gray-700 first-letter:uppercase">
        {dayLabel}{day === today && " · сегодня"}
        {closed && <span className="ml-2 rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-800">у филиала нерабочий день</span>}
      </p>

      {branches.length === 0 ? (
        <p className="rounded-2xl border border-gray-200 bg-white p-10 text-center text-gray-500">
          Сначала создайте филиал и аудитории в разделе <Link href="/dashboard/branches" className="underline">Филиалы</Link>.
        </p>
      ) : rows.length === 0 ? (
        <p className="rounded-2xl border border-gray-200 bg-white p-10 text-center text-gray-500">
          {branch && !isTeacher ? <>В филиале пока нет аудиторий — добавьте их на <Link href={`/dashboard/branches/${branch.id}`} className="underline">странице филиала</Link>.</> : "В этот день занятий нет."}
        </p>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-gray-200 bg-white">
          <DayGrid day={day} today={today} rows={rows} blocks={blocks} startMin={startMin} endMin={endMin} nowMin={day === today ? nowMin : null} closed={closed} />
        </div>
      )}

      <div className="mt-3 flex flex-wrap gap-4 text-xs text-gray-500">
        <Legend cls="bg-sky-100 border-sky-400">Теория (группа)</Legend>
        {lessons.some((l) => l.type === "DRIVING") && <Legend cls="bg-emerald-100 border-emerald-500">Вождение</Legend>}
        <Legend cls="bg-violet-100 border-violet-500">Пробное, 30 мин</Legend>
        <Legend cls="bg-gray-100 border-gray-300">Отменено</Legend>
        {blocks.some((b) => b.movable) && <span className="ml-auto">Занятие можно перетащить: в сторону — время, вверх-вниз — аудитория, на день недели сверху — другой день; за правый край — длительность</span>}
      </div>
    </>
  );
}

function Legend({ cls, children }: { cls: string; children: React.ReactNode }) {
  return (
    <span className="flex items-center gap-1.5">
      <span className={`h-3 w-3 rounded-sm border-l-[3px] ${cls}`} />
      {children}
    </span>
  );
}
