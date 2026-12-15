"use client";

/**
 * The app's own form controls: dropdown, date picker and time picker. They look the same on
 * every system and in both themes, and still behave like form fields: each one keeps a hidden
 * input with the given `name`, so server actions and GET filters read them as before.
 * Dates and times are plain "YYYY-MM-DD" / "HH:mm" strings in Almaty time (see lib/lms/time).
 */
import { Calendar, Check, ChevronDown, ChevronLeft, ChevronRight, Clock, Search } from "lucide-react";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal, flushSync } from "react-dom";
import { isPayDay } from "@/lib/lms/due";
import { addDays, minutesToTime, SLOT_MIN, startOfWeek, timeToMinutes, todayLocal, WEEKDAY_SHORT } from "@/lib/lms/time";
import { inputCls, type Option } from "./ui";

/* ------------------------------------------------------------------ popover */

interface Place {
  host: Element;
  left: number;
  width: number;
  top?: number;
  bottom?: number;
  maxHeight: number;
}

function measure(anchor: HTMLElement, want: number, minWidth: number): Place {
  const r = anchor.getBoundingClientRect();
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const below = vh - r.bottom - 12;
  const above = r.top - 12;
  const up = below < Math.min(want, 240) && above > below;
  const width = Math.min(Math.max(r.width, minWidth), vw - 16);
  return {
    // Inside the app root, so the list gets the app font and the dark palette.
    host: anchor.closest("[data-app]") ?? document.body,
    left: Math.max(8, Math.min(r.left, vw - width - 8)),
    width,
    maxHeight: Math.max(140, Math.min(want, up ? above : below)),
    ...(up ? { bottom: vh - r.top + 6 } : { top: r.bottom + 6 }),
  };
}

/** A panel anchored to a button; follows it on scroll/resize, closes on an outside press. */
function usePopover(want: number, minWidth: number) {
  const anchor = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<Place | null>(null);
  const open = place !== null;

  const show = useCallback(() => {
    if (anchor.current) setPlace(measure(anchor.current, want, minWidth));
  }, [want, minWidth]);
  const hide = useCallback((refocus = false) => {
    setPlace(null);
    if (refocus) anchor.current?.focus();
  }, []);

  useEffect(() => {
    if (!open) return;
    const again = () => {
      if (anchor.current) setPlace(measure(anchor.current, want, minWidth));
    };
    const onScroll = (e: Event) => {
      if (panel.current && e.target instanceof Node && panel.current.contains(e.target)) return;
      again();
    };
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (anchor.current?.contains(t) || panel.current?.contains(t)) return;
      setPlace(null);
    };
    window.addEventListener("resize", again);
    window.addEventListener("scroll", onScroll, true);
    document.addEventListener("pointerdown", onDown, true);
    return () => {
      window.removeEventListener("resize", again);
      window.removeEventListener("scroll", onScroll, true);
      document.removeEventListener("pointerdown", onDown, true);
    };
  }, [open, want, minWidth]);

  return { anchor, panel, place, open, show, hide };
}

function Panel({
  place,
  panelRef,
  children,
  className = "",
  ...rest
}: { place: Place | null; panelRef: React.RefObject<HTMLDivElement | null>; children: React.ReactNode } & React.HTMLAttributes<HTMLDivElement>) {
  if (!place) return null;
  const { host, ...box } = place;
  return createPortal(
    <div
      ref={panelRef}
      data-popover-open
      tabIndex={-1}
      style={box}
      className={`jb-pop fixed z-[200] flex flex-col rounded-xl border border-gray-200 bg-white text-sm text-gray-900 shadow-xl shadow-black/10 outline-none ${className}`}
      {...rest}
    >
      {children}
    </div>,
    host,
  );
}

/** Value that is either driven by the parent (`value`) or kept here (`defaultValue`). */
function useFieldValue(value: string | undefined, defaultValue: string | undefined, anchor: React.RefObject<HTMLButtonElement | null>) {
  const [inner, setInner] = useState(defaultValue ?? "");
  const [seen, setSeen] = useState(defaultValue);
  if (seen !== defaultValue) {
    // The server sent a new starting value (e.g. another day was opened) — follow it.
    setSeen(defaultValue);
    setInner(defaultValue ?? "");
  }
  useEffect(() => {
    const form = anchor.current?.form;
    if (!form) return;
    const onReset = () => setInner(defaultValue ?? "");
    form.addEventListener("reset", onReset);
    return () => form.removeEventListener("reset", onReset);
  }, [anchor, defaultValue]);
  return [value ?? inner, setInner] as const;
}

const noop = () => {};

/** Invisible required field under the button, so the browser's own "fill this in" still works. */
function RequiredGuard({ value, anchor }: { value: string; anchor: React.RefObject<HTMLButtonElement | null> }) {
  return (
    <input
      tabIndex={-1}
      aria-hidden
      required
      value={value}
      onChange={noop}
      onFocus={() => anchor.current?.focus()}
      className="pointer-events-none absolute bottom-0 left-4 h-px w-px opacity-0"
    />
  );
}

interface FieldProps {
  name?: string;
  value?: string;
  defaultValue?: string;
  onChange?: (value: string) => void;
  required?: boolean;
  disabled?: boolean;
  /** Submit the surrounding form as soon as a value is picked (filters). */
  autoSubmit?: boolean;
  /** Classes of the button; defaults to the standard input look. */
  className?: string;
  style?: React.CSSProperties;
  placeholder?: string;
  title?: string;
  "aria-label"?: string;
}

const wrapCls = (cls: string) => `relative ${/(^|\s)w-full(\s|$)/.test(cls) ? "block w-full" : "inline-block"}`;

/* ------------------------------------------------------------------ dropdown */


export function Select({
  options,
  search,
  icon,
  minWidth = 160,
  ...p
}: FieldProps & { options: Option[]; /** Show a search box; by default when there are more than 8 options. */ search?: boolean; icon?: React.ReactNode; minWidth?: number }) {
  const { anchor, panel, place, open: isOpen, show, hide } = usePopover(340, minWidth);
  const [value, setInner] = useFieldValue(p.value, p.defaultValue, anchor);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(-1);
  const typed = useRef({ text: "", at: 0 });
  const listId = useId();

  const searchable = search ?? options.length > 8;
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? options.filter((o) => o.label.toLowerCase().includes(q)) : options;
  }, [options, query]);
  const selected = options.find((o) => o.value === value);
  const cls = p.className ?? inputCls;

  const fresh = useRef(false);
  useEffect(() => {
    if (!isOpen) return;
    // On opening, show the current choice in the middle of the list; afterwards just keep it in view.
    panel.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: fresh.current ? "center" : "nearest" });
    fresh.current = false;
  }, [active, isOpen, panel]);

  const open = () => {
    if (p.disabled) return;
    setQuery("");
    setActive(Math.max(0, options.findIndex((o) => o.value === value)));
    fresh.current = true;
    anchor.current?.focus(); // Safari does not focus a button on click; the arrow keys need it
    show();
  };
  const pick = (o: Option | undefined) => {
    if (!o || o.disabled) return;
    // Commit before submitting, so the hidden input already carries the new value.
    flushSync(() => {
      setInner(o.value);
      p.onChange?.(o.value);
      hide();
    });
    anchor.current?.focus();
    if (p.autoSubmit) anchor.current?.form?.requestSubmit();
  };
  const move = (from: number, step: number) => {
    for (let i = from + step; i >= 0 && i < shown.length; i += step) {
      if (!shown[i].disabled) return setActive(i);
    }
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (!isOpen) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        open();
      }
      return;
    }
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      hide(true);
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      move(active, 1);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      move(active, -1);
    } else if (e.key === "Home") {
      e.preventDefault();
      move(-1, 1);
    } else if (e.key === "End") {
      e.preventDefault();
      move(shown.length, -1);
    } else if (e.key === "Enter" || (e.key === " " && !searchable)) {
      e.preventDefault();
      pick(shown[active]);
    } else if (e.key === "Tab") {
      hide();
    } else if (!searchable && e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      // Type-ahead: "19" jumps to 19:00, "ав" to «Автомат».
      const t = typed.current;
      t.text = e.timeStamp - t.at < 700 ? t.text + e.key.toLowerCase() : e.key.toLowerCase();
      t.at = e.timeStamp;
      const i = shown.findIndex((o) => !o.disabled && o.label.toLowerCase().startsWith(t.text));
      if (i >= 0) setActive(i);
    }
  };

  return (
    <span className={wrapCls(cls)}>
      <button
        ref={anchor}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-controls={listId}
        aria-label={p["aria-label"]}
        title={p.title}
        disabled={p.disabled}
        onClick={() => (isOpen ? hide() : open())}
        onKeyDown={onKey}
        style={p.style}
        className={`${cls} flex items-center gap-2 text-left ${p.disabled ? "cursor-not-allowed opacity-50" : "cursor-pointer"}`}
      >
        {icon}
        <span className={`min-w-0 flex-1 truncate ${selected ? "" : "text-gray-400"}`}>{selected ? selected.label : (p.placeholder ?? "— выберите —")}</span>
        <ChevronDown size={15} className={`shrink-0 opacity-50 transition-transform duration-150 ${isOpen ? "rotate-180" : ""}`} />
      </button>
      {p.name && <input type="hidden" name={p.name} value={value} />}
      {p.required && <RequiredGuard value={value} anchor={anchor} />}
      <Panel place={place} panelRef={panel} className="overflow-hidden">
        {searchable && (
          <div className="flex items-center gap-2 border-b border-gray-100 px-3 py-2">
            <Search size={14} className="shrink-0 text-gray-400" />
            <input
              autoFocus
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setActive(0);
              }}
              onKeyDown={onKey}
              placeholder="Поиск"
              className="w-full bg-transparent text-sm outline-none placeholder:text-gray-400"
            />
          </div>
        )}
        <div id={listId} role="listbox" className="min-h-0 flex-1 overflow-y-auto overscroll-contain py-1">
          {shown.length === 0 && <p className="px-3 py-2 text-gray-400">Ничего не найдено</p>}
          {shown.map((o, i) => (
            <div key={o.value}>
              {o.group && o.group !== shown[i - 1]?.group && <p className="px-3 pb-1 pt-2 text-[11px] font-medium uppercase tracking-wide text-gray-400">{o.group}</p>}
              <div
                role="option"
                aria-selected={o.value === value}
                aria-disabled={o.disabled}
                data-active={i === active}
                onPointerMove={() => {
                  if (i !== active && !o.disabled) setActive(i);
                }}
                onClick={() => pick(o)}
                className={`mx-1 flex items-center gap-2 rounded-lg px-2 py-1.5 ${o.disabled ? "cursor-not-allowed text-gray-400" : "cursor-pointer"} ${i === active && !o.disabled ? "bg-gray-100" : ""} ${o.value === value ? "font-medium" : ""}`}
              >
                <span className="min-w-0 flex-1 break-words">{o.label}</span>
                {o.value === value && <Check size={15} className="shrink-0" />}
              </div>
            </div>
          ))}
        </div>
      </Panel>
    </span>
  );
}

/* ------------------------------------------------------------------ time */

/** Time of day on the schedule's grid (every `step` minutes, 30 by default). */
export function TimeInput({ from = "06:00", to = "23:30", step = SLOT_MIN, ...p }: FieldProps & { from?: string; to?: string; step?: number }) {
  const current = p.value ?? p.defaultValue ?? "";
  const options = useMemo(() => {
    const times = new Set<string>();
    for (let m = timeToMinutes(from); m <= timeToMinutes(to); m += step) times.add(minutesToTime(m));
    if (/^\d{2}:\d{2}$/.test(current)) times.add(current); // keep a value that is off the grid visible
    return [...times].sort().map((t) => ({ value: t, label: t }));
  }, [from, to, step, current]);
  return <Select {...p} options={options} search={false} minWidth={112} placeholder={p.placeholder ?? "--:--"} icon={<Clock size={15} className="shrink-0 opacity-50" />} />;
}

/* ------------------------------------------------------------------ date */

const monthFmt = new Intl.DateTimeFormat("ru-RU", { month: "long", year: "numeric", timeZone: "UTC" });
const dayFmt = new Intl.DateTimeFormat("ru-RU", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const noon = (date: string) => new Date(`${date}T12:00:00Z`);
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const monthLabel = (first: string) => cap(monthFmt.format(noon(first)).replace(/\s*г\.$/, ""));
export const dayLabel = (date: string) => cap(dayFmt.format(noon(date)).replace(/\s*г\.$/, ""));
const firstOfMonth = (date: string) => `${date.slice(0, 7)}-01`;
/** Same day number in the month `n` away (clamped to that month's length). */
function shiftMonth(date: string, n: number): string {
  const first = firstOfMonth(date);
  let target = first;
  for (let i = 0; i < Math.abs(n); i++) target = firstOfMonth(addDays(target, n > 0 ? 31 : -1));
  const last = addDays(firstOfMonth(addDays(target, 31)), -1);
  const day = `${target.slice(0, 8)}${date.slice(8)}`;
  return day > last ? last : day;
}

export function DateInput({ min, max, workDays, ...p }: FieldProps & { /** Earliest and latest day that can be picked, YYYY-MM-DD. */ min?: string; max?: string; /** Only working days can be picked: these ISO weekdays, holidays left out. */ workDays?: number[] }) {
  const closed = (d: string) => !!workDays && !isPayDay(d, workDays);
  const { anchor, panel, place, open: isOpen, show, hide } = usePopover(372, 288);
  const [value, setInner] = useFieldValue(p.value, p.defaultValue, anchor);
  const [cal, setCal] = useState({ cursor: "", today: "" });
  const cls = p.className ?? inputCls;
  const valid = /^\d{4}-\d{2}-\d{2}$/.test(value);

  useEffect(() => {
    if (isOpen) panel.current?.focus();
  }, [isOpen, panel]);

  const open = () => {
    if (p.disabled) return;
    const today = todayLocal();
    setCal({ cursor: valid ? value : min && min > today ? min : max && max < today ? max : today, today });
    show();
  };
  const pick = (d: string) => {
    if (d && ((min && d < min) || (max && d > max) || closed(d))) return;
    flushSync(() => {
      setInner(d);
      p.onChange?.(d);
      hide();
    });
    anchor.current?.focus();
    if (p.autoSubmit && d) anchor.current?.form?.requestSubmit();
  };
  const go = (cursor: string) => setCal((c) => ({ ...c, cursor }));

  const onKey = (e: React.KeyboardEvent) => {
    const step: Record<string, () => string> = {
      ArrowLeft: () => addDays(cal.cursor, -1),
      ArrowRight: () => addDays(cal.cursor, 1),
      ArrowUp: () => addDays(cal.cursor, -7),
      ArrowDown: () => addDays(cal.cursor, 7),
      PageUp: () => shiftMonth(cal.cursor, -1),
      PageDown: () => shiftMonth(cal.cursor, 1),
    };
    if (step[e.key]) {
      e.preventDefault();
      go(step[e.key]());
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      pick(cal.cursor);
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      hide(true);
    } else if (e.key === "Tab") {
      hide();
    }
  };

  const view = cal.cursor ? firstOfMonth(cal.cursor) : "";
  const gridStart = view ? startOfWeek(view) : "";
  const days = (view ? Array.from({ length: 42 }, (_, i) => addDays(gridStart, i)) : []).map((date) => {
    const off = (min !== undefined && date < min) || (max !== undefined && date > max) || closed(date);
    const isValue = date === value;
    const look = isValue
      ? "bg-gray-900 font-semibold text-white"
      : off
        ? "cursor-not-allowed text-gray-300"
        : `hover:bg-gray-100 ${date.slice(0, 7) === view.slice(0, 7) ? "" : "text-gray-400"} ${date === cal.today ? "font-semibold ring-1 ring-inset ring-gray-300" : ""}`;
    return { date, off, cls: `${look} ${date === cal.cursor && !isValue ? "bg-gray-100" : ""}` };
  });
  const navBtn = "rounded-lg p-1.5 text-gray-500 hover:bg-gray-100 hover:text-gray-900";

  return (
    <span className={wrapCls(cls)}>
      <button
        ref={anchor}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        aria-label={p["aria-label"]}
        title={p.title}
        disabled={p.disabled}
        onClick={() => (isOpen ? hide() : open())}
        onKeyDown={(e) => {
          if (!isOpen && (e.key === "ArrowDown" || e.key === " ")) {
            e.preventDefault();
            open();
          }
        }}
        style={p.style}
        className={`${cls} flex items-center gap-2 text-left ${p.disabled ? "cursor-not-allowed opacity-50" : "cursor-pointer"}`}
      >
        <Calendar size={15} className="shrink-0 opacity-50" />
        <span className={`min-w-0 flex-1 truncate ${valid ? "" : "text-gray-400"}`}>{valid ? dayLabel(value) : (p.placeholder ?? "Выберите дату")}</span>
      </button>
      {p.name && <input type="hidden" name={p.name} value={value} />}
      {p.required && <RequiredGuard value={value} anchor={anchor} />}
      <Panel place={place ? { ...place, width: 288 } : null} panelRef={panel} role="dialog" aria-label="Календарь" onKeyDown={onKey} className="overflow-y-auto p-3">
        <div className="mb-2 flex items-center justify-between">
          <button type="button" tabIndex={-1} aria-label="Предыдущий месяц" onClick={() => go(shiftMonth(cal.cursor, -1))} className={navBtn}><ChevronLeft size={16} /></button>
          <p className="text-sm font-semibold">{view && monthLabel(view)}</p>
          <button type="button" tabIndex={-1} aria-label="Следующий месяц" disabled={!!max && !!view && firstOfMonth(addDays(view, 31)) > max} onClick={() => go(shiftMonth(cal.cursor, 1))} className={`${navBtn} disabled:cursor-not-allowed disabled:opacity-30 disabled:hover:bg-transparent`}><ChevronRight size={16} /></button>
        </div>
        <div className="grid grid-cols-7 gap-0.5 text-center">
          {WEEKDAY_SHORT.map((w, i) => (
            <span key={w} className={`pb-1 text-[11px] font-medium ${i > 4 ? "text-red-400" : "text-gray-400"}`}>{w}</span>
          ))}
          {days.map((d) => (
            <button
              key={d.date}
              type="button"
              tabIndex={-1}
              disabled={d.off}
              onClick={() => pick(d.date)}
              className={`h-9 rounded-lg text-sm transition-colors ${d.cls}`}
            >
              {Number(d.date.slice(8))}
            </button>
          ))}
        </div>
        <div className="mt-2 flex items-center justify-between border-t border-gray-100 pt-2 text-xs">
          <button type="button" tabIndex={-1} onClick={() => pick(cal.today)} disabled={(min !== undefined && cal.today < min) || (max !== undefined && cal.today > max) || (!!cal.today && closed(cal.today))} className="rounded-md px-2 py-1 font-medium text-gray-700 hover:bg-gray-100 disabled:opacity-40">Сегодня</button>
          {!p.required && valid && <button type="button" tabIndex={-1} onClick={() => pick("")} className="rounded-md px-2 py-1 text-gray-500 hover:bg-gray-100">Очистить</button>}
        </div>
      </Panel>
    </span>
  );
}

/** Date and time side by side; value is "YYYY-MM-DDTHH:mm" like a datetime-local input. */
export function DateTimeInput({ value, onChange, step = 15, className }: { value: string; onChange: (value: string) => void; step?: number; className?: string }) {
  const [d = "", t = ""] = value.split("T");
  return (
    <span className="inline-flex items-center gap-1.5">
      <DateInput value={d} onChange={(nd) => onChange(nd ? `${nd}T${t || "10:00"}` : "")} className={className} aria-label="Дата" />
      <TimeInput value={t.slice(0, 5)} onChange={(nt) => onChange(`${d || todayLocal()}T${nt}`)} step={step} className={className} aria-label="Время" />
    </span>
  );
}
