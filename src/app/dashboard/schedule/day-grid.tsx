"use client";

/**
 * The day grid: rooms down the side, hours across, lessons as blocks. Blocks can be dragged to
 * another time or room, stretched by the right edge, or dropped on a weekday above the grid.
 * The grid only draws and proposes: what it shows comes from the lessons, and every move is
 * decided by the server (moveLesson → the same booking rules as everywhere else).
 */
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { moveLesson } from "../_actions/lessons";
import { layoutLanes } from "@/lib/lms/grid";
import { MAX_LESSON_MIN } from "@/lib/lms/schedule";
import { minutesToTime, SLOT_MIN } from "@/lib/lms/time";
import { dayLabel } from "../_ui/controls";

const SLOT_W = 56; // one 30-minute column
const LANE_H = 58; // one lesson high
const LABEL_W = 168;
const PX_PER_MIN = SLOT_W / SLOT_MIN;

export interface GridRow {
  /** Room id, or "none" for lessons without a room. */
  key: string;
  title: string;
  sub: string;
  branchId: string | null;
  /** Trials may be held here. */
  trial: boolean;
  /** Working hours of the room's branch on this day, minutes; null = closed that day. */
  hours: [number, number] | null;
}

const clearDropHover = () => document.querySelectorAll("[data-drop-hover]").forEach((el) => el.removeAttribute("data-drop-hover"));

export interface GridBlock {
  id: string;
  rowKey: string;
  branchId: string;
  /** Minutes from midnight (Almaty). */
  start: number;
  end: number;
  type: "THEORY" | "DRIVING" | "TRIAL";
  cancelled: boolean;
  title: string;
  sub: string;
  short: string;
  noTeacher: boolean;
  card: "✓" | "отметить" | null;
  dim: boolean;
  movable: boolean;
  /** What the server had when the page was drawn — sent back so a stale page can't overwrite. */
  seen: { startsAt: string; endsAt: string; roomId: string | null };
}

const TONE = {
  THEORY: "bg-sky-50 border-sky-400 text-sky-950 hover:bg-sky-100",
  DRIVING: "bg-emerald-50 border-emerald-500 text-emerald-950 hover:bg-emerald-100",
  TRIAL: "bg-violet-50 border-violet-500 text-violet-950 hover:bg-violet-100",
} as const;

interface Drag {
  id: string;
  mode: "move" | "resize";
  /** Minutes between the block's start and where it was grabbed. */
  grab: number;
  downX: number;
  downY: number;
  /** Past the few pixels that tell a drag from a click. */
  active: boolean;
  start: number;
  end: number;
  rowKey: string;
  /** Top of the target row inside the grid, px. */
  top: number;
  /** Dropping here moves the lesson to another day (a weekday above the grid). */
  dropDate: string | null;
  problem: string | null;
  /** Sliding back after a refused drop. */
  returning?: boolean;
}

export function DayGrid({
  day,
  today,
  rows,
  blocks,
  startMin,
  endMin,
  nowMin,
  closed,
}: {
  day: string;
  today: string;
  rows: GridRow[];
  blocks: GridBlock[];
  startMin: number;
  endMin: number;
  /** Current time if `day` is today. */
  nowMin: number | null;
  closed: boolean;
}) {
  const box = useRef<HTMLDivElement>(null);
  const lanesEl = useRef(new Map<string, HTMLDivElement>());
  const suppressClick = useRef(false);
  const [drag, setDrag] = useState<Drag | null>(null);
  // Where a dropped block sits until the server answers.
  const [pending, setPending] = useState<{ id: string; start: number; end: number; rowKey: string; gone: boolean } | null>(null);
  const [seenBlocks, setSeenBlocks] = useState(blocks);
  if (seenBlocks !== blocks) {
    // Fresh data from the server (after a move, or someone else's change) — it wins.
    setSeenBlocks(blocks);
    setPending(null);
  }
  const [toast, setToast] = useState<{ text: string; ok: boolean; href?: string } | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const say = (t: { text: string; ok: boolean; href?: string }) => {
    clearTimeout(toastTimer.current);
    setToast(t);
    toastTimer.current = setTimeout(() => setToast(null), t.ok ? 4000 : 7000);
  };

  // Esc lets go of the block without moving it.
  const dragging = drag !== null;
  useEffect(() => {
    if (!dragging) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      suppressClick.current = true; // letting go of the mouse after Esc must not open the lesson
      clearDropHover();
      setDrag(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [dragging]);

  const slots = Array.from({ length: (endMin - startMin) / SLOT_MIN }, (_, i) => startMin + i * SLOT_MIN);
  const gridW = slots.length * SLOT_W;
  const shown = blocks.filter((b) => !(pending?.gone && pending.id === b.id)).map((b) => (pending && pending.id === b.id ? { ...b, start: pending.start, end: pending.end, rowKey: pending.rowKey } : b));
  const byId = new Map(blocks.map((b) => [b.id, b]));
  const rowByKey = new Map(rows.map((r) => [r.key, r]));

  /** Why this block can't sit there — the quick local answer; the server has the final word. */
  const problemAt = (b: GridBlock, start: number, end: number, rowKey: string): string | null => {
    const row = rowByKey.get(rowKey);
    if (!row) return "Сюда нельзя";
    if (rowKey === "none" && b.rowKey !== "none") return "Занятию нужна аудитория";
    if (row.branchId && row.branchId !== b.branchId) return "Аудитория другого филиала";
    if (b.type === "TRIAL" && rowKey !== "none" && !row.trial) return "Эта аудитория не для пробных занятий";
    if (day < today || (day === today && nowMin !== null && start < nowMin)) return "Это время уже прошло";
    if (row.hours === null) return "У филиала нерабочий день";
    if (rowKey !== "none" && (start < row.hours[0] || end > row.hours[1])) return `Вне часов работы филиала (${minutesToTime(row.hours[0])}–${minutesToTime(row.hours[1])})`;
    if (rowKey !== "none" && shown.some((o) => o.id !== b.id && !o.cancelled && o.rowKey === rowKey && o.start < end && start < o.end)) return "Аудитория в это время занята";
    return null;
  };

  const topOf = (rowKey: string) => {
    const el = lanesEl.current.get(rowKey);
    return el && box.current ? el.getBoundingClientRect().top - box.current.getBoundingClientRect().top : 0;
  };

  const onDown = (e: React.PointerEvent, b: GridBlock, mode: Drag["mode"]) => {
    suppressClick.current = false;
    if (!b.movable || e.button !== 0 || e.pointerType === "touch" || pending) return;
    const lane = lanesEl.current.get(b.rowKey);
    if (!lane) return;
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const atMin = startMin + (e.clientX - lane.getBoundingClientRect().left) / PX_PER_MIN;
    setDrag({ id: b.id, mode, grab: atMin - b.start, downX: e.clientX, downY: e.clientY, active: false, start: b.start, end: b.end, rowKey: b.rowKey, top: topOf(b.rowKey), dropDate: null, problem: null });
  };

  const onMove = (e: React.PointerEvent) => {
    if (!drag || drag.returning) return;
    const b = byId.get(drag.id);
    if (!b) return;
    if (!drag.active && Math.hypot(e.clientX - drag.downX, e.clientY - drag.downY) < 5) return;
    const lane = lanesEl.current.get(b.rowKey);
    const scroller = box.current?.parentElement;
    if (!lane) return;
    // Near the edge of a wide day — scroll it along.
    if (scroller) {
      const r = scroller.getBoundingClientRect();
      if (e.clientX > r.right - 48) scroller.scrollLeft += 14;
      else if (e.clientX < r.left + LABEL_W + 48) scroller.scrollLeft -= 14;
    }
    const atMin = startMin + (e.clientX - lane.getBoundingClientRect().left) / PX_PER_MIN;
    const snap = (m: number) => Math.round(m / SLOT_MIN) * SLOT_MIN;
    let { start, end, rowKey } = { start: b.start, end: b.end, rowKey: b.rowKey };
    let dropDate: string | null = null;
    if (drag.mode === "resize") {
      end = Math.min(endMin, Math.max(b.start + SLOT_MIN, Math.min(b.start + MAX_LESSON_MIN, snap(atMin))));
    } else {
      const len = b.end - b.start;
      start = Math.min(endMin - len, Math.max(startMin, snap(atMin - drag.grab)));
      end = start + len;
      for (const [key, el] of lanesEl.current) {
        const r = el.getBoundingClientRect();
        if (e.clientY >= r.top && e.clientY < r.bottom) rowKey = key;
      }
      // Over a weekday above the grid: the lesson goes to that day, same time and room.
      const pill = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>("[data-drop-date]");
      dropDate = pill?.dataset.dropDate && pill.dataset.dropDate !== day ? pill.dataset.dropDate : null;
      if (dropDate) [start, end, rowKey] = [b.start, b.end, b.rowKey];
    }
    clearDropHover();
    if (dropDate) document.querySelector(`[data-drop-date="${dropDate}"]`)?.setAttribute("data-drop-hover", "");
    const problem = dropDate ? (dropDate < today ? "Этот день уже прошёл" : null) : problemAt(b, start, end, rowKey);
    setDrag({ ...drag, active: true, start, end, rowKey, top: topOf(rowKey), dropDate, problem });
  };

  const finish = (d: Drag, b: GridBlock) => {
    clearDropHover();
    const same = !d.dropDate && d.start === b.start && d.end === b.end && d.rowKey === b.rowKey;
    if (same) return setDrag(null);
    if (d.problem) {
      // Not allowed: slide back and say why.
      say({ text: d.problem, ok: false });
      setDrag({ ...d, start: b.start, end: b.end, rowKey: b.rowKey, top: topOf(b.rowKey), dropDate: null, returning: true });
      setTimeout(() => setDrag((cur) => (cur?.returning ? null : cur)), 240);
      return;
    }
    setDrag(null);
    setPending({ id: b.id, start: d.start, end: d.end, rowKey: d.rowKey, gone: !!d.dropDate });
    void moveLesson({
      id: b.id,
      date: d.dropDate ?? day,
      time: minutesToTime(d.start),
      minutes: d.end - d.start,
      roomId: d.rowKey === "none" ? null : d.rowKey,
      seen: b.seen,
    })
      .then((res) => {
        if (res.error) {
          setPending(null);
          say({ text: res.error, ok: false });
        } else if (d.dropDate) {
          say({ text: `Перенесено на ${dayLabel(d.dropDate)}, ${minutesToTime(d.start)}`, ok: true, href: `?date=${d.dropDate}` });
        } else {
          say({ text: `Перенесено: ${minutesToTime(d.start)}–${minutesToTime(d.end)}${d.rowKey !== b.rowKey ? ` · ${rowByKey.get(d.rowKey)?.title ?? ""}` : ""}`, ok: true });
        }
      })
      .catch(() => {
        setPending(null);
        say({ text: "Не получилось связаться с сервером — занятие осталось на месте", ok: false });
      });
  };

  const onUp = () => {
    if (!drag || drag.returning) return;
    const b = byId.get(drag.id);
    if (!drag.active || !b) return setDrag(null);
    suppressClick.current = true; // the click that follows a drag must not open the lesson
    finish(drag, b);
  };

  const dragged = drag?.active ? byId.get(drag.id) : undefined;

  return (
    <>
      <div
        ref={box}
        className={`relative ${drag?.active ? "cursor-grabbing select-none" : ""}`}
        style={{ width: LABEL_W + gridW, minWidth: "100%" }}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={() => {
          clearDropHover();
          setDrag(null);
        }}
      >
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
          const items = shown.filter((b) => b.rowKey === r.key);
          const placed = new Map(layoutLanes(items.map((b) => ({ id: b.id, start: b.start, end: b.end }))).map((p) => [p.id, p]));
          const lanes = Math.max(1, ...[...placed.values()].map((p) => p.lanes));
          const target = dragged && drag && !drag.dropDate && drag.rowKey === r.key;
          return (
            <div key={r.key} className="flex border-b border-gray-200 last:border-b-0">
              <div className="sticky left-0 z-20 flex shrink-0 flex-col justify-center border-r border-gray-200 bg-white px-3" style={{ width: LABEL_W }}>
                <p className="truncate text-sm font-semibold">{r.title}</p>
                <p className="truncate text-xs text-gray-500">{r.sub}</p>
              </div>
              <div
                ref={(el) => {
                  if (el) lanesEl.current.set(r.key, el);
                  else lanesEl.current.delete(r.key);
                }}
                className={`relative transition-colors ${target ? (drag.problem ? "bg-red-50/70" : "bg-emerald-50/70") : closed ? "bg-gray-50/80" : ""}`}
                style={{ width: gridW, height: lanes * LANE_H + 8 }}
              >
                {slots.map((m, i) => (
                  <div key={m} className={`absolute inset-y-0 ${m % 60 === 0 ? "border-l border-gray-200" : "border-l border-dashed border-gray-100"}`} style={{ left: i * SLOT_W }} />
                ))}
                {items.map((b) => {
                  const p = placed.get(b.id)!;
                  const width = Math.max(SLOT_W - 4, (b.end - b.start) * PX_PER_MIN - 4);
                  const lifting = dragged?.id === b.id;
                  return (
                    <Block
                      key={b.id}
                      b={b}
                      compact={width < 110}
                      style={{ left: (b.start - startMin) * PX_PER_MIN + 2, width, top: p.lane * LANE_H + 5, height: LANE_H - 6, opacity: lifting ? 0.3 : b.dim ? 0.3 : 1 }}
                      className={lifting ? "border-dashed" : pending?.id === b.id ? "animate-pulse" : !pending && !drag ? "transition-[left,top,width,background-color,opacity,box-shadow] duration-200" : ""}
                      onMoveDown={(e) => onDown(e, b, "move")}
                      onResizeDown={b.type !== "TRIAL" ? (e) => onDown(e, b, "resize") : undefined}
                      onClick={(e) => {
                        if (!suppressClick.current) return;
                        suppressClick.current = false;
                        e.preventDefault();
                      }}
                    />
                  );
                })}
              </div>
            </div>
          );
        })}

        {/* The block in hand: follows the pointer in 30-minute steps */}
        {dragged && drag && !drag.dropDate && (
          <div
            className={`pointer-events-none absolute z-30 rounded-md border-l-[3px] px-2 py-1 text-[11px] leading-tight shadow-xl ring-2 transition-[left,top,width] ease-out ${drag.returning ? "duration-200" : "duration-100"} ${TONE[dragged.type]} ${drag.problem ? "ring-red-500" : "ring-emerald-500"}`}
            style={{ left: LABEL_W + (drag.start - startMin) * PX_PER_MIN + 2, top: drag.top + 5, width: Math.max(SLOT_W - 4, (drag.end - drag.start) * PX_PER_MIN - 4), height: LANE_H - 6 }}
          >
            <p className="font-semibold">{minutesToTime(drag.start)}–{minutesToTime(drag.end)}</p>
            <p className="truncate font-medium">{dragged.title}</p>
            <p className={`truncate ${drag.problem ? "font-medium text-red-700" : "opacity-70"}`}>{drag.problem ?? (drag.returning ? "" : "отпустите, чтобы перенести")}</p>
          </div>
        )}

        {/* Current time: one thin red line down the whole grid */}
        {nowMin !== null && nowMin >= startMin && nowMin <= endMin && (
          <div className="pointer-events-none absolute bottom-0 top-0 z-10 w-[1.5px] bg-red-500" style={{ left: LABEL_W + (nowMin - startMin) * PX_PER_MIN }}>
            <span className="absolute -left-[3px] top-7 h-[7px] w-[7px] rounded-full bg-red-500" />
            <span className="absolute left-1.5 top-1 rounded bg-red-500 px-1 text-[10px] font-medium leading-4 text-white">{minutesToTime(nowMin)}</span>
          </div>
        )}
      </div>

      {dragged && drag?.dropDate && (
        <p className="pointer-events-none fixed left-1/2 top-4 z-[150] -translate-x-1/2 rounded-full bg-gray-900 px-4 py-2 text-sm font-medium text-white shadow-lg">
          {drag.problem ?? `Отпустите — занятие перейдёт на ${dayLabel(drag.dropDate)}, ${minutesToTime(drag.start)}`}
        </p>
      )}
      {toast && (
        <p role="status" className={`jb-pop fixed bottom-6 left-1/2 z-[150] flex -translate-x-1/2 items-center gap-3 rounded-xl px-4 py-2.5 text-sm font-medium shadow-lg ${toast.ok ? "bg-gray-900 text-white" : "bg-red-600 text-white"}`}>
          {toast.text}
          {toast.href && <Link href={toast.href} className="underline">Открыть этот день</Link>}
        </p>
      )}
    </>
  );
}

function Block({
  b,
  style,
  compact,
  className,
  onMoveDown,
  onResizeDown,
  onClick,
}: {
  b: GridBlock;
  style: React.CSSProperties;
  compact: boolean;
  className: string;
  onMoveDown: (e: React.PointerEvent) => void;
  onResizeDown?: (e: React.PointerEvent) => void;
  onClick: (e: React.MouseEvent) => void;
}) {
  const s = minutesToTime(b.start);
  const e = minutesToTime(b.end);
  return (
    <Link
      href={`/dashboard/lessons/${b.id}`}
      title={`${s}–${e} ${b.title} — ${b.sub}${b.movable ? "\nПеретащите, чтобы перенести" : ""}`}
      style={style}
      draggable={false}
      onDragStart={(ev) => ev.preventDefault()}
      onPointerDown={onMoveDown}
      onClick={onClick}
      className={`absolute select-none overflow-hidden rounded-md border-l-[3px] px-2 py-1 text-[11px] leading-tight shadow-sm ${b.movable ? "cursor-grab hover:shadow-md" : ""} ${
        b.cancelled ? "border-gray-300 bg-gray-100 text-gray-400 line-through" : b.noTeacher ? `${TONE[b.type]} ring-1 ring-amber-400` : TONE[b.type]
      } ${className}`}
    >
      {b.card && (
        <span className={`absolute right-1 top-1 rounded px-1 text-[9px] font-semibold ${b.card === "✓" ? "text-emerald-700" : "bg-amber-400 text-amber-950"}`}>
          {b.card}
        </span>
      )}
      {compact ? (
        <>
          <p className="font-semibold">{s}</p>
          <p className="truncate font-medium">{b.short}</p>
          <p className="truncate opacity-70">{b.sub.split(" · ")[0]}</p>
        </>
      ) : (
        <>
          <p className="pr-10 font-semibold">{s}–{e}</p>
          <p className="truncate font-medium">{b.title}</p>
          <p className="truncate opacity-70">{b.sub}</p>
        </>
      )}
      {b.movable && onResizeDown && (
        <span
          onPointerDown={onResizeDown}
          title="Потяните, чтобы изменить длительность"
          className="absolute inset-y-0 right-0 w-2 cursor-ew-resize rounded-r-md transition-colors hover:bg-black/15"
        />
      )}
    </Link>
  );
}
