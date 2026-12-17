"use client";

/**
 * Lays a course's hours out as lessons. Two ways to work, both ending in the same plain list
 * of lessons that is sent to the server:
 *   • a template — weekdays, start time and lesson length — from which the lessons are generated
 *     with the same planLessons() the tests cover;
 *   • editing the list itself — any lesson's date, start or length, adding, removing, repeating.
 * Every change is dry-run on the server (checkPlan), so clashes show before saving.
 */
import { Copy, Plus, RotateCcw, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { checkPlan, type PlanCheck } from "../_actions/groups";
import { DateInput, Select, TimeInput } from "../_ui/controls";
import { MAX_LESSON_MIN, planLessons, planMinutes, planProblems, type DayPattern, type PlannedLesson } from "@/lib/lms/schedule";
import { addDays, fmtHours, minutesToTime, SLOT_MIN, timeToMinutes, WEEKDAY_SHORT } from "@/lib/lms/time";

const LENGTHS = Array.from({ length: MAX_LESSON_MIN / SLOT_MIN }, (_, i) => (i + 1) * SLOT_MIN);
const lengthOptions = LENGTHS.map((m) => ({ value: String(m), label: fmtHours(m) }));
const endOf = (l: PlannedLesson) => minutesToTime(Math.min(timeToMinutes(l.startTime) + l.minutes, 24 * 60 - 1));
const byTime = (a: PlannedLesson, b: PlannedLesson) => `${a.date} ${a.startTime}`.localeCompare(`${b.date} ${b.startTime}`);
const small = "rounded-lg border border-gray-300 bg-white px-2.5 py-1.5 text-sm outline-none transition-colors focus:border-gray-900";

export interface BuilderContext {
  branchId?: string;
  roomId?: string;
  teacherId?: string;
  /** Set when re-planning an existing group: its room, teacher and students are checked. */
  groupId?: string;
}

export function ScheduleBuilder({
  budget,
  from,
  initial,
  preset,
  context,
}: {
  /** Minutes that can be placed (the whole course, or what is left of it). */
  budget: number;
  /** Earliest day a lesson may be on, YYYY-MM-DD. */
  from: string;
  /** Lessons to start from (re-planning); without them the template is used. */
  initial?: PlannedLesson[];
  /** Days and start time the template opens with — a group proposed from the waiting pool. */
  preset?: { weekdays: number[]; startTime: string; minutes?: number };
  context: BuilderContext;
}) {
  // Template
  const [fromDate, setFromDate] = useState(initial?.[0]?.date ?? from);
  const [same, setSame] = useState(true);
  const [weekdays, setWeekdays] = useState<number[]>(preset?.weekdays.length ? preset.weekdays : [1, 3, 5]);
  const [startTime, setStartTime] = useState(preset?.startTime ?? "19:00");
  const [minutes, setMinutes] = useState(preset?.minutes && LENGTHS.includes(preset.minutes) ? preset.minutes : 120);
  const [perDay, setPerDay] = useState<DayPattern[]>([]);
  const [skip, setSkip] = useState<string[]>([]);
  // Hand-edited list; null = follow the template.
  const [rows, setRows] = useState<PlannedLesson[] | null>(initial?.length ? [...initial].sort(byTime) : null);

  const days: DayPattern[] = useMemo(
    () => (same ? weekdays.map((weekday) => ({ weekday, startTime, minutes })) : perDay),
    [same, weekdays, startTime, minutes, perDay],
  );
  const lessons = useMemo(() => rows ?? planLessons({ fromDate, days, minutes: budget, skip }), [rows, fromDate, days, budget, skip]);
  const placed = planMinutes(lessons);
  const local = useMemo(() => (lessons.length ? planProblems(lessons, budget) : []), [lessons, budget]);

  // Server dry run, a moment after the last change.
  const { branchId, roomId, teacherId, groupId } = context;
  const [check, setCheck] = useState<{ key: string; result: PlanCheck } | null>(null);
  const key = JSON.stringify([lessons, branchId, roomId, teacherId, groupId]);
  useEffect(() => {
    if (lessons.length === 0) return;
    let stale = false;
    const t = setTimeout(() => {
      checkPlan({ branchId, roomId, teacherId, groupId, lessons })
        .then((result) => {
          if (!stale) setCheck({ key, result });
        })
        .catch(() => {});
    }, 350);
    return () => {
      stale = true;
      clearTimeout(t);
    };
    // `key` stands for lessons + context.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  const checked = check?.key === key ? check.result : null;
  const clashes = checked ? checked.lessons.filter((l) => l.length).length : 0;

  const edit = (i: number, patch: Partial<PlannedLesson>) => setRows(lessons.map((l, j) => (j === i ? { ...l, ...patch } : l)).sort(byTime));
  const remove = (i: number) => {
    if (rows) setRows(rows.filter((_, j) => j !== i));
    else setSkip([...skip, lessons[i].date]); // template: that day is a day off, the hours move to the end
  };
  const last = lessons.at(-1);
  const add = (copyOf?: PlannedLesson) => {
    const left = Math.max(SLOT_MIN, budget - placed);
    const base = copyOf ?? last ?? { date: fromDate, startTime, minutes };
    const next: PlannedLesson = {
      date: last ? addDays(copyOf ? copyOf.date : last.date, 7) : fromDate,
      startTime: base.startTime,
      minutes: copyOf ? base.minutes : Math.min(base.minutes, left),
    };
    setRows([...lessons, next].sort(byTime));
  };
  const rebuild = () => {
    setRows(null);
    setSkip([]);
  };
  const toggleDay = (d: number) => {
    if (same) return setWeekdays(weekdays.includes(d) ? weekdays.filter((x) => x !== d) : [...weekdays, d].sort());
    setPerDay(perDay.some((p) => p.weekday === d) ? perDay.filter((p) => p.weekday !== d) : [...perDay, { weekday: d, startTime, minutes }].sort((a, b) => a.weekday - b.weekday));
  };
  const setMode = (uniform: boolean) => {
    if (!uniform && perDay.length === 0) setPerDay(weekdays.map((weekday) => ({ weekday, startTime, minutes })));
    setSame(uniform);
  };
  const activeDays = same ? weekdays : [...new Set(perDay.map((p) => p.weekday))];
  const count = Math.ceil(budget / minutes);
  const tail = budget - (count - 1) * minutes;

  return (
    <div className="rounded-xl border border-gray-200 bg-gray-50/60 p-4">
      <input type="hidden" name="lessons" value={JSON.stringify(lessons)} />
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-sm font-semibold text-gray-800">Расписание курса · {fmtHours(budget)}</p>
        <div className="inline-flex rounded-lg bg-gray-200/70 p-0.5 text-xs font-medium">
          {([[true, "Все занятия одинаковые"], [false, "Свой день — своё время"]] as const).map(([v, label]) => (
            <button key={label} type="button" onClick={() => setMode(v)} className={`rounded-md px-2.5 py-1 transition-colors ${same === v ? "bg-white text-gray-900 shadow-sm" : "text-gray-600 hover:text-gray-900"}`}>
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Template */}
      <div className={`mt-3 flex flex-col gap-3 ${rows ? "opacity-50" : ""}`}>
        <div className="flex flex-wrap items-end gap-3">
          <Labeled label="Начать не раньше"><DateInput value={fromDate} onChange={(d) => d && setFromDate(d)} min={from} className={`${small} w-44`} required /></Labeled>
          <Labeled label="Дни занятий">
            <div className="flex gap-1">
              {WEEKDAY_SHORT.map((w, i) => (
                <button
                  key={w}
                  type="button"
                  onClick={() => toggleDay(i + 1)}
                  className={`h-[34px] w-10 rounded-lg border text-sm font-medium transition-colors ${activeDays.includes(i + 1) ? "border-gray-900 bg-gray-900 text-white" : "border-gray-300 bg-white text-gray-600 hover:border-gray-500"}`}
                >
                  {w}
                </button>
              ))}
            </div>
          </Labeled>
          {same && (
            <>
              <Labeled label="Начало"><TimeInput value={startTime} onChange={setStartTime} className={`${small} w-28`} /></Labeled>
              <Labeled label="Длится"><Select value={String(minutes)} onChange={(v) => setMinutes(Number(v))} options={lengthOptions} search={false} minWidth={104} className={`${small} w-28`} /></Labeled>
              <p className="pb-2 text-xs text-gray-500">
                = {count} {plural(count)}{tail !== minutes && `, последнее — ${fmtHours(tail)}`}
              </p>
            </>
          )}
        </div>
        {!same && (
          <div className="flex flex-col gap-1.5">
            {perDay.length === 0 && <p className="text-xs text-gray-500">Отметьте дни недели — для каждого появится своя строка с временем и длительностью.</p>}
            {perDay.map((p, i) => (
              <div key={i} className="flex flex-wrap items-center gap-2 text-sm">
                <span className="w-8 font-medium">{WEEKDAY_SHORT[p.weekday - 1]}</span>
                <TimeInput value={p.startTime} onChange={(v) => setPerDay(perDay.map((x, j) => (j === i ? { ...x, startTime: v } : x)))} className={`${small} w-28`} aria-label="Начало" />
                <Select value={String(p.minutes)} onChange={(v) => setPerDay(perDay.map((x, j) => (j === i ? { ...x, minutes: Number(v) } : x)))} options={lengthOptions} search={false} minWidth={104} className={`${small} w-28`} aria-label="Длится" />
                <span className="text-xs text-gray-500">до {minutesToTime(Math.min(timeToMinutes(p.startTime) + p.minutes, 1439))}</span>
                <button type="button" title="Ещё одно занятие в этот день" onClick={() => setPerDay([...perDay.slice(0, i + 1), { ...p, startTime: minutesToTime(Math.min(timeToMinutes(p.startTime) + p.minutes + SLOT_MIN, 23 * 60)) }, ...perDay.slice(i + 1)])} className="rounded-md p-1 text-gray-400 hover:bg-gray-200 hover:text-gray-900"><Plus size={15} /></button>
                <button type="button" title="Убрать" onClick={() => setPerDay(perDay.filter((_, j) => j !== i))} className="rounded-md p-1 text-gray-400 hover:bg-gray-200 hover:text-gray-900"><X size={15} /></button>
              </div>
            ))}
          </div>
        )}
      </div>
      {rows && (
        <p className="mt-2 flex flex-wrap items-center gap-2 text-xs text-gray-600">
          Вы меняли занятия вручную — шаблон выше больше не действует.
          <button type="button" onClick={rebuild} className="inline-flex items-center gap-1 rounded-md bg-white px-2 py-1 font-medium text-gray-800 ring-1 ring-gray-300 hover:bg-gray-50"><RotateCcw size={12} /> Собрать заново по шаблону</button>
        </p>
      )}

      {/* Hours meter */}
      <div className="mt-4">
        <div className="flex items-baseline justify-between text-sm">
          <p className="font-medium">
            {lessons.length} {plural(lessons.length)} · расставлено {fmtHours(placed)} из {fmtHours(budget)}
          </p>
          {placed < budget && <p className="text-xs font-medium text-amber-700">не расставлено {fmtHours(budget - placed)}</p>}
          {placed > budget && <p className="text-xs font-medium text-red-600">лишних {fmtHours(placed - budget)}</p>}
          {placed === budget && lessons.length > 0 && <p className="text-xs font-medium text-emerald-700">весь курс расставлен</p>}
        </div>
        <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-gray-200">
          <div className={`h-full rounded-full transition-all duration-300 ${placed > budget ? "bg-red-500" : placed === budget ? "bg-emerald-500" : "bg-gray-900"}`} style={{ width: `${Math.min(100, budget ? (placed / budget) * 100 : 0)}%` }} />
        </div>
      </div>

      {/* The lessons */}
      <ol className="mt-3 flex flex-col gap-1">
        {lessons.map((l, i) => {
          const issues = checked?.lessons[i] ?? [];
          return (
            <li key={`${l.date}-${l.startTime}-${i}`} className={`rounded-lg border bg-white px-2 py-1.5 ${issues.length ? "border-red-300" : "border-gray-200"}`}>
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <span className="w-6 text-right font-mono text-xs text-gray-400">{i + 1}</span>
                <DateInput value={l.date} onChange={(d) => d && edit(i, { date: d })} min={from} className={`${small} w-44`} aria-label={`Дата занятия ${i + 1}`} required />
                <TimeInput value={l.startTime} onChange={(v) => edit(i, { startTime: v })} className={`${small} w-28`} aria-label={`Начало занятия ${i + 1}`} />
                <Select value={String(l.minutes)} onChange={(v) => edit(i, { minutes: Number(v) })} options={lengthOptions} search={false} minWidth={104} className={`${small} w-24`} aria-label={`Длительность занятия ${i + 1}`} />
                <span className="text-xs text-gray-500">до {endOf(l)}</span>
                <span className="ml-auto flex items-center">
                  <button type="button" title="Повторить через неделю" onClick={() => add(l)} className="rounded-md p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-900"><Copy size={14} /></button>
                  <button type="button" title={rows ? "Убрать занятие" : "В этот день занятия не будет — часы перейдут в конец"} onClick={() => remove(i)} className="rounded-md p-1.5 text-gray-400 hover:bg-gray-100 hover:text-red-600"><X size={15} /></button>
                </span>
              </div>
              {issues.length > 0 && <p className="mt-1 pl-8 text-xs text-red-600">{issues.join("; ")}</p>}
            </li>
          );
        })}
      </ol>
      {lessons.length === 0 && <p className="mt-3 rounded-lg border border-dashed border-gray-300 px-3 py-4 text-center text-sm text-gray-500">Отметьте дни занятий — список появится здесь.</p>}

      <div className="mt-2 flex flex-wrap items-center gap-3">
        <button type="button" onClick={() => add()} className="inline-flex items-center gap-1 rounded-lg border border-gray-300 bg-white px-2.5 py-1.5 text-xs font-medium text-gray-800 hover:bg-gray-50"><Plus size={13} /> Добавить занятие</button>
        {skip.length > 0 && !rows && (
          <button type="button" onClick={() => setSkip([])} className="text-xs text-gray-500 underline">Вернуть пропущенные дни ({skip.length})</button>
        )}
        <p className="text-xs text-gray-500">
          {lessons.length > 0 && !checked ? "Проверяем занятость…" : clashes ? <span className="font-medium text-red-600">Не получится сохранить — исправьте занятия, отмеченные красным ({clashes})</span> : lessons.length > 0 ? "Аудитория, преподаватель и часы работы филиала проверены — свободно." : ""}
        </p>
      </div>
      {[...new Set([...local, ...(checked?.general ?? [])])].map((g) => (
        <p key={g} className="mt-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{g}</p>
      ))}
      <p className="mt-3 text-xs text-gray-500">
        Время — с шагом 30 минут. Курс теории — {fmtHours(budget)}{context.groupId ? " (осталось расставить)" : ""}: занятия делят эти часы между собой, длиннее занятие — меньше занятий.
      </p>
    </div>
  );
}

function Labeled({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-xs font-medium text-gray-600">{label}</span>
      {children}
    </div>
  );
}

function plural(n: number): string {
  const a = n % 10;
  const b = n % 100;
  return a === 1 && b !== 11 ? "занятие" : a >= 2 && a <= 4 && (b < 12 || b > 14) ? "занятия" : "занятий";
}

