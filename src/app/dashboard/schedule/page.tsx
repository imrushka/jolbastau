import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { requireSection } from "@/lib/lms/access";
import { layoutLanes } from "@/lib/lms/grid";
import { addDays, localParts, minutesToTime, parseLocal, SLOT_MIN, startOfWeek, timeToMinutes, todayLocal, WEEKDAY_SHORT } from "@/lib/lms/time";
import { AutoSubmitDate, AutoSubmitSelect } from "../_ui/form";
import { LinkButton, PageHeader } from "../_ui/ui";

const SLOT_W = 56; // one 30-minute column
const LANE_H = 58; // one lesson high
const LABEL_W = 168;
const selectCls = "w-52 rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm outline-none focus:border-gray-900";
const PX_PER_MIN = SLOT_W / SLOT_MIN;
const navCls = "rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-sm hover:bg-gray-50";

/** One day at a time: rooms down the left side, hours across. */
export default async function SchedulePage({ searchParams }: PageProps<"/dashboard/schedule">) {
  const viewer = await requireSection("schedule");
  const sp = await searchParams;
  const get = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : "");

  const isTeacher = viewer.role === "TEACHER";
  const branches = await prisma.branch.findMany({
    where: { online: false, ...(viewer.role === "BRANCH_MANAGER" && viewer.branchId ? { id: viewer.branchId } : {}) },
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
  const slots = Array.from({ length: (endMin - startMin) / SLOT_MIN }, (_, i) => startMin + i * SLOT_MIN);
  const gridW = slots.length * SLOT_W;
  const now = new Date();
  const nowMin = localParts(now).minutes;

  // Rows: the rooms. A teacher (or «все филиалы») sees only rooms that have something that day.
  const allRooms = shown.flatMap((b) => b.rooms.map((r) => ({ key: r.id, title: r.name, sub: `${branch ? "" : `${b.name} · `}${r.capacity} мест` })));
  const used = new Set(lessons.map((l) => l.roomId));
  const rows = (isTeacher || !branch ? allRooms.filter((r) => used.has(r.key)) : allRooms);
  const known = new Set(allRooms.map((r) => r.key));
  const rowOf = (l: (typeof lessons)[number]) => (l.roomId && known.has(l.roomId) ? l.roomId : "none");
  // Lessons that take no room (driving outside, or a room that was deleted) get their own row — only when there are any.
  if (lessons.some((l) => rowOf(l) === "none")) rows.push({ key: "none", title: "Без аудитории", sub: "занятия вне аудиторий" });

  const byRow = new Map<string, typeof lessons>();
  for (const l of lessons) byRow.set(rowOf(l), [...(byRow.get(rowOf(l)) ?? []), l]);

  const qs = (patch: Record<string, string | null>) => {
    const p = new URLSearchParams();
    const base: Record<string, string> = { date: day };
    if (branch && viewer.role !== "BRANCH_MANAGER") base.branch = branch.id;
    else if (!branch && !isTeacher) base.branch = "all";
    if (teacherFilter && !isTeacher) base.teacher = teacherFilter;
    for (const [k, v] of Object.entries({ ...base, ...patch })) if (v) p.set(k, v);
    return `/dashboard/schedule?${p.toString()}`;
  };
  const weekdayOfDay = (d: string) => localParts(parseLocal(d, "12:00")).weekday;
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
              <LinkButton href="/dashboard/sales?tab=trials" variant="secondary">+ Пробное</LinkButton>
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
              className={`rounded-lg px-2.5 py-1 text-center text-sm font-medium ${d === day ? "bg-white shadow-sm" : "text-gray-600 hover:text-gray-900"}`}
            >
              {WEEKDAY_SHORT[weekdayOfDay(d) - 1]} <span className={d === today ? "font-semibold text-red-600" : "text-gray-400"}>{Number(d.slice(8))}</span>
            </Link>
          ))}
        </div>
        <form method="get" action="/dashboard/schedule" className="flex items-center gap-2">
          {branch && viewer.role !== "BRANCH_MANAGER" && <input type="hidden" name="branch" value={branch.id} />}
          {!branch && !isTeacher && <input type="hidden" name="branch" value="all" />}
          {teacherFilter && !isTeacher && <input type="hidden" name="teacher" value={teacherFilter} />}
          <AutoSubmitDate name="date" defaultValue={day} aria-label="Выбрать дату" className="rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-sm outline-none focus:border-gray-900" />
        </form>

        {!isTeacher && (
          <form method="get" action="/dashboard/schedule" className="ml-auto flex flex-wrap items-center gap-2">
            <input type="hidden" name="date" value={day} />
            {viewer.role !== "BRANCH_MANAGER" && (
              <AutoSubmitSelect name="branch" defaultValue={branch?.id ?? "all"} className={selectCls}>
                <option value="all">Все филиалы</option>
                {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </AutoSubmitSelect>
            )}
            <AutoSubmitSelect name="teacher" defaultValue={teacherFilter} className={selectCls}>
              <option value="">Все преподаватели</option>
              {teachers.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </AutoSubmitSelect>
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
          <div className="relative" style={{ width: LABEL_W + gridW, minWidth: "100%" }}>
            {/* Hours across the top: full hours strong, half hours faint */}
            <div className="flex border-b border-gray-200">
              <div className="sticky left-0 z-20 shrink-0 border-r border-gray-200 bg-white" style={{ width: LABEL_W }} />
              <div className="relative h-8" style={{ width: gridW }}>
                {slots.map((m, i) => (
                  <span key={m} className={`absolute top-2 -translate-x-1/2 ${m % 60 === 0 ? "text-[11px] font-medium text-gray-600" : "text-[10px] text-gray-300"} ${i === 0 ? "!translate-x-1" : ""}`} style={{ left: i * SLOT_W }}>
                    {minutesToTime(m)}
                  </span>
                ))}
              </div>
            </div>

            {rows.map((r) => {
              const items = byRow.get(r.key) ?? [];
              const placed = new Map(
                layoutLanes(
                  items.map((l) => {
                    const st = localParts(l.startsAt).minutes;
                    return { id: l.id, start: st, end: st + (l.endsAt.getTime() - l.startsAt.getTime()) / 60_000 };
                  }),
                ).map((p) => [p.id, p]),
              );
              const lanes = Math.max(1, ...[...placed.values()].map((p) => p.lanes));
              return (
                <div key={r.key} className="flex border-b border-gray-200 last:border-b-0">
                  <div className="sticky left-0 z-20 flex shrink-0 flex-col justify-center border-r border-gray-200 bg-white px-3" style={{ width: LABEL_W }}>
                    <p className="truncate text-sm font-semibold">{r.title}</p>
                    <p className="truncate text-xs text-gray-500">{r.sub}</p>
                  </div>
                  <div className={`relative ${closed ? "bg-gray-50/80" : ""}`} style={{ width: gridW, height: lanes * LANE_H + 8 }}>
                    {slots.map((m, i) => (
                      <div key={m} className={`absolute inset-y-0 ${m % 60 === 0 ? "border-l border-gray-200" : "border-l border-dashed border-gray-100"}`} style={{ left: i * SLOT_W }} />
                    ))}
                    {items.map((l) => {
                      const p = placed.get(l.id)!;
                      const width = Math.max(SLOT_W - 4, (p.end - p.start) * PX_PER_MIN - 4);
                      return (
                        <LessonBlock
                          key={l.id}
                          lesson={l}
                          now={now}
                          style={{ left: (p.start - startMin) * PX_PER_MIN + 2, width, top: p.lane * LANE_H + 5, height: LANE_H - 6, opacity: groupHighlight && l.groupId !== groupHighlight ? 0.3 : 1 }}
                          compact={width < 110}
                        />
                      );
                    })}
                  </div>
                </div>
              );
            })}

            {/* Current time: one thin red line down the whole grid */}
            {day === today && nowMin >= startMin && nowMin <= endMin && (
              <div className="pointer-events-none absolute bottom-0 top-0 z-10 w-[1.5px] bg-red-500" style={{ left: LABEL_W + (nowMin - startMin) * PX_PER_MIN }}>
                <span className="absolute -left-[3px] top-7 h-[7px] w-[7px] rounded-full bg-red-500" />
                <span className="absolute left-1.5 top-1 rounded bg-red-500 px-1 text-[10px] font-medium leading-4 text-white">{minutesToTime(nowMin)}</span>
              </div>
            )}
          </div>
        </div>
      )}

      <div className="mt-3 flex flex-wrap gap-4 text-xs text-gray-500">
        <Legend cls="bg-sky-100 border-sky-400">Теория (группа)</Legend>
        {lessons.some((l) => l.type === "DRIVING") && <Legend cls="bg-emerald-100 border-emerald-500">Вождение</Legend>}
        <Legend cls="bg-violet-100 border-violet-500">Пробное, 30 мин</Legend>
        <Legend cls="bg-gray-100 border-gray-300">Отменено</Legend>
      </div>
    </>
  );
}

const TONE = {
  THEORY: "bg-sky-50 border-sky-400 text-sky-950 hover:bg-sky-100",
  DRIVING: "bg-emerald-50 border-emerald-500 text-emerald-950 hover:bg-emerald-100",
  TRIAL: "bg-violet-50 border-violet-500 text-violet-950 hover:bg-violet-100",
} as const;

function LessonBlock({
  lesson: l,
  now,
  style,
  compact,
}: {
  now: Date;
  lesson: {
    id: string;
    type: keyof typeof TONE;
    status: string;
    startsAt: Date;
    endsAt: Date;
    number: number | null;
    teacher: { name: string } | null;
    cardSubmittedAt: Date | null;
    room: { name: string } | null;
    group: { name: string } | null;
    attendances: { student: { name: string } }[];
  };
  style: React.CSSProperties;
  compact: boolean;
}) {
  const cancelled = l.status === "CANCELLED";
  const s = localParts(l.startsAt).time;
  const e = localParts(l.endsAt).time;
  const title =
    l.type === "THEORY"
      ? `${l.group?.name ?? "Теория"}${l.number ? ` · №${l.number}` : ""}`
      : `${l.type === "TRIAL" ? "Пробное" : "Вождение"}: ${l.attendances[0]?.student.name ?? "—"}`;
  const sub = [l.teacher?.name ?? "без преподавателя", l.type === "THEORY" && `${l.attendances.length} чел.`].filter(Boolean).join(" · ");
  const ended = l.endsAt <= now;
  // Ended lessons: ✓ card submitted, or "отметить" while the attendance card is still open.
  const cardState = cancelled || !ended ? null : l.cardSubmittedAt ? "✓" : "отметить";
  return (
    <Link
      href={`/dashboard/lessons/${l.id}`}
      title={`${s}–${e} ${title} — ${sub}`}
      style={style}
      className={`absolute overflow-hidden rounded-md border-l-[3px] px-2 py-1 text-[11px] leading-tight shadow-sm transition-colors ${
        cancelled ? "border-gray-300 bg-gray-100 text-gray-400 line-through" : !l.teacher ? `${TONE[l.type]} ring-1 ring-amber-400` : TONE[l.type]
      }`}
    >
      {cardState && (
        <span className={`absolute right-1 top-1 rounded px-1 text-[9px] font-semibold ${cardState === "✓" ? "text-emerald-700" : "bg-amber-400 text-amber-950"}`}>
          {cardState}
        </span>
      )}
      {compact ? (
        <>
          <p className="font-semibold">{s}</p>
          <p className="truncate font-medium">{l.type === "THEORY" ? title : l.attendances[0]?.student.name ?? "—"}</p>
          <p className="truncate opacity-70">{l.teacher?.name ?? "без преп."}</p>
        </>
      ) : (
        <>
          <p className="pr-10 font-semibold">{s}–{e}</p>
          <p className="truncate font-medium">{title}</p>
          <p className="truncate opacity-70">{sub}</p>
        </>
      )}
    </Link>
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
