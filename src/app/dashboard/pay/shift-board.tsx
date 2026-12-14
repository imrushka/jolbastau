"use client";

/**
 * The shift sheet: every day of the weeks on screen is a time scale. A switch puts the day on
 * the sheet, the ends of the bar say from when to when the person worked. Days the branch is
 * closed are there too and can be switched on the same way.
 */
import { useRef, useState, useTransition } from "react";
import { setShift } from "../_actions/pay";
import { toast } from "../_ui/toast";
import { SHIFT_MIN_LENGTH, SHIFT_STEP } from "@/lib/lms/pay";
import { hoursNumber, minutesToTime } from "@/lib/lms/time";

export interface ShiftDay {
  day: string;
  /** "Пн" */
  weekday: string;
  /** "14 дек" */
  label: string;
  /** The branch does not work on this weekday. */
  dayOff: boolean;
  /** One of the school's holidays: not part of the month's norm. */
  holiday?: boolean;
  otherMonth: boolean;
  today: boolean;
  /** Why the day cannot be changed; null = it can. */
  locked: string | null;
  shift: Range | null;
}
export interface ShiftWeek {
  title: string;
  days: ShiftDay[];
}
type Range = [from: number, to: number];
type Edge = "from" | "to" | "both";

const SCALE_FROM = 6 * 60;
const SCALE_TO = 24 * 60;
const SPAN = SCALE_TO - SCALE_FROM;
const TICKS = [6, 9, 12, 15, 18, 21, 24];
const pct = (min: number) => `${((Math.min(Math.max(min, SCALE_FROM), SCALE_TO) - SCALE_FROM) / SPAN) * 100}%`;
const snap = (min: number) => Math.round(min / SHIFT_STEP) * SHIFT_STEP;
const time = (min: number) => (min === 24 * 60 ? "24:00" : minutesToTime(min));

function moved(start: Range, edge: Edge, delta: number): Range {
  const [a, b] = start;
  if (edge === "from") return [Math.min(Math.max(snap(a + delta), SCALE_FROM), b - SHIFT_MIN_LENGTH), b];
  if (edge === "to") return [a, Math.max(Math.min(snap(b + delta), SCALE_TO), a + SHIFT_MIN_LENGTH)];
  const d = Math.min(Math.max(snap(delta), SCALE_FROM - a), SCALE_TO - b);
  return [a + d, b + d];
}

export function ShiftBoard({ userId, weeks, usual }: { userId: string; weeks: ShiftWeek[]; /** Hours a day gets when it is switched on. */ usual: Range }) {
  // What the person has changed and the server has not answered about yet; `null` = switched off.
  const [drafts, setDrafts] = useState<Record<string, Range | null>>({});
  const [, startTransition] = useTransition();
  const last = useRef<Record<string, Range>>({});
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const shown = (d: ShiftDay): Range | null => (d.day in drafts ? drafts[d.day] : d.shift);
  const draft = (day: string, value: Range | null) => setDrafts((m) => ({ ...m, [day]: value }));
  const settle = (day: string) => setDrafts((m) => { const next = { ...m }; delete next[day]; return next; });

  const save = (day: string, value: Range | null) =>
    new Promise<{ error?: string }>((resolve) => {
      draft(day, value);
      startTransition(async () => {
        const r = await setShift({ userId, day, fromMin: value ? value[0] : null, toMin: value ? value[1] : null });
        settle(day);
        if (r.error) toast(r.error, { tone: "error" });
        resolve(r);
      });
    });

  const toggle = (d: ShiftDay) => {
    const now = shown(d);
    if (now) {
      last.current[d.day] = now;
      void save(d.day, null).then((r) => {
        if (!r.error) toast(`Смена за ${d.label} убрана`, { undo: async () => { const back = await save(d.day, now); return back.error ? back : { text: "Смена возвращена" }; } });
      });
    } else void save(d.day, last.current[d.day] ?? usual);
  };

  /** Arrow keys on a handle: move it, and save once the keys rest. */
  const nudge = (d: ShiftDay, edge: Edge, delta: number) => {
    const now = shown(d);
    if (!now) return;
    const next = moved(now, edge, delta);
    draft(d.day, next);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void save(d.day, next), 600);
  };

  return (
    <div className="flex flex-col gap-4">
      {weeks.map((w) => {
        const minutes = w.days.reduce((sum, d) => { const s = shown(d); return sum + (s ? s[1] - s[0] : 0); }, 0);
        const count = w.days.filter((d) => shown(d)).length;
        return (
          <section key={w.days[0].day} className="rounded-2xl border border-gray-200 bg-white">
            <header className="flex flex-wrap items-baseline justify-between gap-2 border-b border-gray-100 px-4 py-3 sm:px-5">
              <h3 className="text-sm font-semibold text-gray-900">{w.title}</h3>
              <p className="text-sm text-gray-500">{count > 0 ? <><span className="font-semibold text-gray-900">{hoursNumber(minutes)} ч</span> · смен: {count}</> : "смен нет"}</p>
            </header>
            <div className="px-4 pb-3 pt-2 sm:px-5">
              <div className="hidden sm:grid sm:grid-cols-[2.75rem_5.5rem_minmax(0,1fr)_9.5rem] sm:items-end sm:gap-3">
                <span /><span />
                <div className="relative h-4 text-[10px] text-gray-400">
                  {TICKS.map((h) => <span key={h} className="absolute -translate-x-1/2" style={{ left: pct(h * 60) }}>{String(h).padStart(2, "0")}</span>)}
                </div>
                <span />
              </div>
              <ul className="divide-y divide-gray-100">
                {w.days.map((d) => (
                  <Row key={d.day} d={d} value={shown(d)} onToggle={() => toggle(d)} onDraft={(v) => draft(d.day, v)} onCommit={(v) => void save(d.day, v)} onNudge={(edge, delta) => nudge(d, edge, delta)} />
                ))}
              </ul>
            </div>
          </section>
        );
      })}
    </div>
  );
}

function Row({ d, value, onToggle, onDraft, onCommit, onNudge }: {
  d: ShiftDay; value: Range | null; onToggle: () => void; onDraft: (v: Range) => void; onCommit: (v: Range) => void; onNudge: (edge: Edge, delta: number) => void;
}) {
  const track = useRef<HTMLDivElement>(null);
  const drag = useRef<{ edge: Edge; x: number; width: number; start: Range; now: Range } | null>(null);
  const on = value !== null;
  const locked = d.locked !== null;

  const down = (edge: Edge, e: React.PointerEvent<HTMLElement>) => {
    if (locked || !value || !track.current) return;
    e.preventDefault();
    e.stopPropagation();
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* the pointer is already gone; the drag simply ends on release */ }
    drag.current = { edge, x: e.clientX, width: track.current.getBoundingClientRect().width, start: value, now: value };
  };
  const move = (e: React.PointerEvent<HTMLElement>) => {
    const g = drag.current;
    if (!g) return;
    const next = moved(g.start, g.edge, ((e.clientX - g.x) / g.width) * SPAN);
    if (next[0] === g.now[0] && next[1] === g.now[1]) return;
    g.now = next;
    onDraft(next);
  };
  const up = () => {
    const g = drag.current;
    drag.current = null;
    if (g && (g.now[0] !== g.start[0] || g.now[1] !== g.start[1])) onCommit(g.now);
  };
  const keys = (edge: Edge) => (e: React.KeyboardEvent) => {
    const step = e.shiftKey ? 60 : SHIFT_STEP;
    if (e.key === "ArrowLeft" || e.key === "ArrowDown") { e.preventDefault(); onNudge(edge, -step); }
    if (e.key === "ArrowRight" || e.key === "ArrowUp") { e.preventDefault(); onNudge(edge, step); }
  };
  return (
    <li className={`grid grid-cols-[2.75rem_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 py-2 sm:grid-cols-[2.75rem_5.5rem_minmax(0,1fr)_9.5rem] ${d.otherMonth ? "opacity-70" : ""}`}>
      <button
        type="button" role="switch" aria-checked={on} disabled={locked} onClick={onToggle}
        title={d.locked ?? (on ? "Убрать смену" : "Отметить смену")} aria-label={`${d.weekday} ${d.label}: смена`}
        className={`relative h-6 w-11 shrink-0 rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${on ? "bg-emerald-500" : "bg-gray-300"}`}
      >
        <span className={`absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform ${on ? "translate-x-5" : ""}`} />
      </button>
      <p className="min-w-0 text-sm leading-tight">
        <span className={`font-semibold ${d.dayOff || d.holiday ? "text-red-600" : "text-gray-900"}`}>{d.weekday}</span>{" "}
        <span className={d.today ? "rounded bg-gray-900 px-1 py-px font-medium text-white" : "text-gray-600"}>{d.label}</span>
        {d.holiday ? <span className="block text-[11px] leading-tight text-gray-400">праздник</span> : d.dayOff && <span className="block text-[11px] leading-tight text-gray-400">выходной филиала</span>}
      </p>
      <p className={`whitespace-nowrap text-right text-sm sm:order-last ${on ? "text-gray-900" : "text-gray-400"}`}>
        {on ? <><span className="font-medium tabular-nums">{time(value[0])}–{time(value[1])}</span> <span className="text-gray-500">· {hoursNumber(value[1] - value[0])} ч</span></> : d.locked ?? "нет смены"}
      </p>
      {/* On a phone a day that cannot be filled in yet keeps to one line. */}
      <div className={`col-span-3 sm:col-span-1 ${locked && !on ? "hidden sm:block" : ""}`}>
        <div
          ref={track}
          onClick={() => { if (!on && !locked) onToggle(); }}
          title={!on && !locked ? "Нажмите, чтобы отметить смену" : undefined}
          className={`relative h-9 rounded-lg ${on ? "bg-gray-100" : locked ? "bg-gray-50" : "cursor-pointer border border-dashed border-gray-300 bg-gray-50 hover:bg-gray-100"}`}
        >
          {TICKS.slice(1, -1).map((h) => <span key={h} className="absolute inset-y-1.5 w-px bg-gray-200" style={{ left: pct(h * 60) }} />)}
          {on && (
            <div
              onPointerDown={(e) => down("both", e)} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
              className={`absolute inset-y-1 flex touch-none items-center justify-between rounded-md px-3.5 text-[11px] font-semibold text-white shadow-sm ${locked ? "bg-gray-400" : "cursor-grab bg-emerald-500 active:cursor-grabbing"}`}
              style={{ left: pct(value[0]), right: `calc(100% - ${pct(value[1])})` }}
            >
              {value[1] - value[0] >= 180 && <><span className="pointer-events-none tabular-nums">{time(value[0])}</span><span className="pointer-events-none tabular-nums">{time(value[1])}</span></>}
              {!locked && <Handle edge="from" min={value[0]} label={`${d.weekday} ${d.label}: начало смены`} onPointerDown={(e) => down("from", e)} onPointerMove={move} onPointerUp={up} onKeyDown={keys("from")} />}
              {!locked && <Handle edge="to" min={value[1]} label={`${d.weekday} ${d.label}: конец смены`} onPointerDown={(e) => down("to", e)} onPointerMove={move} onPointerUp={up} onKeyDown={keys("to")} />}
            </div>
          )}
        </div>
      </div>
    </li>
  );
}

function Handle({ edge, min, label, onPointerDown, onPointerMove, onPointerUp, onKeyDown }: {
  edge: "from" | "to"; min: number; label: string;
  onPointerDown: (e: React.PointerEvent<HTMLElement>) => void; onPointerMove: (e: React.PointerEvent<HTMLElement>) => void; onPointerUp: () => void; onKeyDown: (e: React.KeyboardEvent) => void;
}) {
  return (
    <span
      role="slider" tabIndex={0} aria-label={label} aria-valuemin={SCALE_FROM} aria-valuemax={SCALE_TO} aria-valuenow={min} aria-valuetext={time(min)}
      onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp} onKeyDown={onKeyDown}
      className={`group/h absolute inset-y-0 z-10 flex w-6 cursor-ew-resize touch-none items-center justify-center outline-none ${edge === "from" ? "-left-3" : "-right-3"}`}
    >
      <span className="h-5 w-1.5 rounded-full bg-white shadow ring-1 ring-emerald-700/40 transition-transform group-hover/h:scale-110 group-focus-visible/h:ring-2 group-focus-visible/h:ring-gray-900" />
    </span>
  );
}
