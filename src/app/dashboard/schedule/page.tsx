import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { requireSection } from "@/lib/lms/access";
import { layoutLanes } from "@/lib/lms/grid";
import { addDays, localParts, minutesToTime, parseLocal, SLOT_MIN, startOfWeek, timeToMinutes, todayLocal, WEEKDAY_SHORT } from "@/lib/lms/time";
import { AutoSubmitSelect } from "../_ui/form";
import { LinkButton, PageHeader } from "../_ui/ui";

const SLOT_PX = 30; // one 30-minute row
const selectCls = "w-52 rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm outline-none focus:border-gray-900";
const PX_PER_MIN = SLOT_PX / SLOT_MIN;

type View = "week" | "day";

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

  const view: View = get("view") === "day" ? "day" : "week";
  const anchor = /^\d{4}-\d{2}-\d{2}$/.test(get("date")) ? get("date") : todayLocal();
  const requestedBranch = get("branch");
  const branch =
    viewer.role === "BRANCH_MANAGER"
      ? branches[0]
      : branches.find((b) => b.id === requestedBranch) ?? (isTeacher || requestedBranch === "all" ? undefined : branches[0]);
  const teacherFilter = isTeacher ? viewer.teacherId ?? "none" : get("teacher");
  const groupHighlight = get("group");

  const days = view === "week" ? Array.from({ length: 7 }, (_, i) => addDays(startOfWeek(anchor), i)) : [anchor];
  const from = parseLocal(days[0], "00:00");
  const to = parseLocal(addDays(days.at(-1)!, 1), "00:00");

  const [lessons, teachers] = await Promise.all([
    prisma.lesson.findMany({
      where: {
        startsAt: { gte: from, lt: to },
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

  // Visible hours: the branch's working hours, stretched to fit any lesson outside them.
  let startMin = timeToMinutes(branch?.opensAt ?? "08:00");
  let endMin = timeToMinutes(branch?.closesAt ?? "21:00");
  for (const l of lessons) {
    const s = localParts(l.startsAt).minutes;
    const e = s + (l.endsAt.getTime() - l.startsAt.getTime()) / 60_000;
    startMin = Math.min(startMin, s);
    endMin = Math.max(endMin, Math.min(e, 24 * 60));
  }
  startMin = Math.floor(startMin / 60) * 60;
  endMin = Math.ceil(endMin / 60) * 60;
  const slots = Array.from({ length: (endMin - startMin) / SLOT_MIN }, (_, i) => startMin + i * SLOT_MIN);
  const now = new Date();
  const nowMin = localParts(now).minutes;

  // Columns: days of the week, or (day view) the branch's rooms plus a column for lessons without a room.
  type Column = { key: string; title: string; sub?: string; muted?: boolean; today?: boolean };
  const today = todayLocal();
  const showsToday = days.includes(today);
  let columns: Column[];
  let columnOf: (l: (typeof lessons)[number]) => string;
  if (view === "week") {
    columns = days.map((d) => ({
      key: d,
      title: `${WEEKDAY_SHORT[localParts(parseLocal(d, "12:00")).weekday - 1]}, ${Number(d.slice(8))}.${d.slice(5, 7)}`,
      muted: branch ? !branch.workDays.includes(localParts(parseLocal(d, "12:00")).weekday) : false,
      today: d === today,
    }));
    columnOf = (l) => localParts(l.startsAt).date;
  } else {
    const rooms = branch?.rooms ?? [];
    columns = [
      ...rooms.map((r) => ({ key: r.id, title: r.name, sub: `${r.capacity} мест` })),
      { key: "none", title: "Без аудитории", sub: "вождение, пробные" },
    ];
    columnOf = (l) => (l.roomId && rooms.some((r) => r.id === l.roomId) ? l.roomId : "none");
  }

  const byColumn = new Map<string, typeof lessons>();
  for (const l of lessons) {
    const k = columnOf(l);
    byColumn.set(k, [...(byColumn.get(k) ?? []), l]);
  }

  const qs = (patch: Record<string, string | null>) => {
    const p = new URLSearchParams();
    const base: Record<string, string> = { view, date: anchor };
    if (branch && viewer.role !== "BRANCH_MANAGER") base.branch = branch.id;
    else if (!branch && !isTeacher) base.branch = "all";
    if (teacherFilter && !isTeacher) base.teacher = teacherFilter;
    for (const [k, v] of Object.entries({ ...base, ...patch })) if (v) p.set(k, v);
    return `/dashboard/schedule?${p.toString()}`;
  };
  const step = view === "week" ? 7 : 1;
  const rangeLabel =
    view === "week"
      ? `${Number(days[0].slice(8))}.${days[0].slice(5, 7)} — ${Number(days[6].slice(8))}.${days[6].slice(5, 7)}.${days[6].slice(0, 4)}`
      : new Intl.DateTimeFormat("ru-RU", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(`${anchor}T12:00:00Z`));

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
              {viewer.role !== "SALES" && <LinkButton href="/dashboard/lessons/new" variant="secondary">+ Вождение</LinkButton>}
              {viewer.role !== "SALES" && <LinkButton href="/dashboard/groups/new">+ Группа</LinkButton>}
            </>
          )
        }
      />

      {/* Toolbar */}
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="inline-flex rounded-xl bg-gray-100 p-1">
          {(isTeacher ? (["week"] as const) : (["week", "day"] as const)).map((v) => (
            <Link key={v} href={qs({ view: v })} className={`rounded-lg px-3 py-1.5 text-sm font-medium ${view === v ? "bg-white shadow-sm" : "text-gray-600"}`}>
              {v === "week" ? "Неделя" : "День по аудиториям"}
            </Link>
          ))}
        </div>
        <div className="flex items-center gap-1">
          <Link href={qs({ date: addDays(anchor, -step) })} className="rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-sm hover:bg-gray-50" aria-label="Назад">‹</Link>
          <Link href={qs({ date: today })} className="rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-sm hover:bg-gray-50">Сегодня</Link>
          <Link href={qs({ date: addDays(anchor, step) })} className="rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-sm hover:bg-gray-50" aria-label="Вперёд">›</Link>
        </div>
        <p className="text-sm font-medium text-gray-700 first-letter:uppercase">{rangeLabel}</p>

        {!isTeacher && (
          <form method="get" action="/dashboard/schedule" className="ml-auto flex flex-wrap items-center gap-2">
            <input type="hidden" name="view" value={view} />
            <input type="hidden" name="date" value={anchor} />
            {viewer.role !== "BRANCH_MANAGER" && (
              <AutoSubmitSelect name="branch" defaultValue={branch?.id ?? "all"} className={selectCls}>
                {view === "week" && <option value="all">Все филиалы</option>}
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

      {view === "day" && !branch ? (
        <p className="rounded-2xl border border-gray-200 bg-white p-10 text-center text-gray-500">Выберите филиал, чтобы увидеть аудитории.</p>
      ) : branches.length === 0 ? (
        <p className="rounded-2xl border border-gray-200 bg-white p-10 text-center text-gray-500">
          Сначала создайте филиал и аудитории в разделе <Link href="/dashboard/branches" className="underline">Филиалы</Link>.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-gray-200 bg-white">
          <div style={{ minWidth: 56 + columns.length * 150 }}>
            {/* Header row */}
            <div className="grid" style={{ gridTemplateColumns: `56px repeat(${columns.length}, minmax(150px, 1fr))` }}>
              <div className="sticky left-0 z-20 border-b border-gray-200 bg-white" />
              {columns.map((c) => (
                <div key={c.key} className={`border-b border-l border-gray-200 px-3 py-2 ${c.today ? "bg-gray-900 text-white" : c.muted ? "bg-gray-50 text-gray-400" : ""}`}>
                  <p className="text-sm font-semibold">{c.title}{view === "week" && c.today ? " · сегодня" : ""}</p>
                  {c.sub && <p className="text-xs text-gray-500">{c.sub}</p>}
                </div>
              ))}
            </div>

            {/* Body: 30-minute rows — full hours strong, half hours faint */}
            <div className="relative grid" style={{ gridTemplateColumns: `56px repeat(${columns.length}, minmax(150px, 1fr))`, height: slots.length * SLOT_PX }}>
              <div className="sticky left-0 z-10 bg-white">
                {slots.map((m) => (
                  <div key={m} className="relative text-right" style={{ height: SLOT_PX }}>
                    {m % 60 === 0 ? (
                      <span className="absolute right-2 top-1 text-[11px] font-medium text-gray-600">{minutesToTime(m)}</span>
                    ) : (
                      <span className="absolute right-2 top-1 text-[10px] text-gray-300">{minutesToTime(m)}</span>
                    )}
                  </div>
                ))}
              </div>

              {columns.map((c) => {
                const items = byColumn.get(c.key) ?? [];
                const placed = new Map(
                  layoutLanes(
                    items.map((l) => {
                      const st = localParts(l.startsAt).minutes;
                      return { id: l.id, start: st, end: st + (l.endsAt.getTime() - l.startsAt.getTime()) / 60_000 };
                    }),
                  ).map((p) => [p.id, p]),
                );
                return (
                  <div key={c.key} className={`relative border-l border-gray-200 ${c.today ? "bg-gray-50/40" : c.muted ? "bg-gray-50/80" : ""}`}>
                    {slots.map((m, i) => (
                      <div
                        key={m}
                        className={`absolute inset-x-0 ${m % 60 === 0 ? "border-t border-gray-200" : "border-t border-dashed border-gray-100"}`}
                        style={{ top: i * SLOT_PX }}
                      />
                    ))}
                    {items.map((l) => {
                      const p = placed.get(l.id)!;
                      const top = (p.start - startMin) * PX_PER_MIN + 1;
                      const height = Math.max(26, (p.end - p.start) * PX_PER_MIN - 3);
                      const dim = groupHighlight && l.groupId !== groupHighlight;
                      return (
                        <LessonBlock
                          key={l.id}
                          lesson={l}
                          now={now}
                          style={{
                            top,
                            height,
                            left: `calc(${(p.lane / p.lanes) * 100}% + 3px)`,
                            width: `calc(${100 / p.lanes}% - 6px)`,
                            opacity: dim ? 0.3 : 1,
                          }}
                          showRoom={view === "week"}
                          compact={height < 56}
                        />
                      );
                    })}
                  </div>
                );
              })}

              {/* Current time: one thin red line across the whole grid */}
              {showsToday && nowMin >= startMin && nowMin <= endMin && (
                <div className="pointer-events-none absolute right-0 z-30 h-[1.5px] bg-red-500" style={{ left: 50, top: (nowMin - startMin) * PX_PER_MIN }}>
                  <span className="absolute -left-1 -top-[3px] h-[7px] w-[7px] rounded-full bg-red-500" />
                  <span className="absolute -top-2 left-2 rounded bg-red-500 px-1 text-[10px] font-medium leading-4 text-white">{minutesToTime(nowMin)}</span>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      <div className="mt-3 flex flex-wrap gap-4 text-xs text-gray-500">
        <Legend cls="bg-sky-100 border-sky-400">Теория (группа)</Legend>
        <Legend cls="bg-emerald-100 border-emerald-500">Вождение</Legend>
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
  showRoom,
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
  showRoom: boolean;
  compact: boolean;
}) {
  const cancelled = l.status === "CANCELLED";
  const s = localParts(l.startsAt).time;
  const e = localParts(l.endsAt).time;
  const title =
    l.type === "THEORY"
      ? `${l.group?.name ?? "Теория"}${l.number ? ` · №${l.number}` : ""}`
      : `${l.type === "TRIAL" ? "Пробное" : "Вождение"}: ${l.attendances[0]?.student.name ?? "—"}`;
  const sub = [l.teacher?.name ?? "без преподавателя", showRoom && l.room?.name, l.type === "THEORY" && `${l.attendances.length} чел.`].filter(Boolean).join(" · ");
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
        <p className="truncate pr-8"><span className="font-semibold">{s}</span> {title}</p>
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
