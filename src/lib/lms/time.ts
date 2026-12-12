/**
 * All scheduling happens in Almaty time. Kazakhstan has been on a single fixed UTC+5
 * offset (no DST) since 2024-03-01, so a constant offset is exact and keeps the math
 * independent of the server's own time zone (the Docker container runs in UTC).
 */
export const TZ = "Asia/Almaty";
const OFFSET_MS = 5 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

const pad = (n: number) => String(n).padStart(2, "0");

/** "2026-12-07" + "10:30" (Almaty) → Date */
export function parseLocal(date: string, time: string): Date {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) {
    throw new Error(`Bad date/time: ${date} ${time}`);
  }
  return new Date(`${date}T${time}:00+05:00`);
}

export interface LocalParts {
  date: string; // YYYY-MM-DD
  time: string; // HH:mm
  /** ISO weekday: 1 = Monday … 7 = Sunday */
  weekday: number;
  /** Minutes since local midnight */
  minutes: number;
}

export function localParts(d: Date): LocalParts {
  const s = new Date(d.getTime() + OFFSET_MS);
  const y = s.getUTCFullYear();
  const m = s.getUTCMonth() + 1;
  const day = s.getUTCDate();
  const hh = s.getUTCHours();
  const mm = s.getUTCMinutes();
  return {
    date: `${y}-${pad(m)}-${pad(day)}`,
    time: `${pad(hh)}:${pad(mm)}`,
    weekday: ((s.getUTCDay() + 6) % 7) + 1,
    minutes: hh * 60 + mm,
  };
}

export function addDays(date: string, n: number): string {
  const t = Date.parse(`${date}T00:00:00Z`) + n * DAY_MS;
  return new Date(t).toISOString().slice(0, 10);
}

export function weekdayOf(date: string): number {
  return ((new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7) + 1;
}

/** Monday of the week containing `date`. */
export function startOfWeek(date: string): string {
  return addDays(date, 1 - weekdayOf(date));
}

export function todayLocal(now = new Date()): string {
  return localParts(now).date;
}

export function timeToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

export const WEEKDAY_SHORT = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"] as const;

const dateFmt = new Intl.DateTimeFormat("ru-RU", { timeZone: TZ, day: "numeric", month: "short", year: "numeric" });
const shortDateFmt = new Intl.DateTimeFormat("ru-RU", { timeZone: TZ, day: "numeric", month: "short" });
const timeFmt = new Intl.DateTimeFormat("ru-RU", { timeZone: TZ, hour: "2-digit", minute: "2-digit" });

export const fmtDate = (d: Date) => dateFmt.format(d);
export const fmtShortDate = (d: Date) => shortDateFmt.format(d);
export const fmtTime = (d: Date) => timeFmt.format(d);
export const fmtDateTime = (d: Date) => `${shortDateFmt.format(d)}, ${timeFmt.format(d)}`;
export const fmtRange = (a: Date, b: Date) => `${fmtDateTime(a)}–${timeFmt.format(b)}`;

export function fmtMoney(n: number): string {
  return `${n.toLocaleString("ru-RU")} ₸`;
}

/** Every event in the LMS starts on a :00/:30 boundary and lasts a multiple of this. */
export const SLOT_MIN = 30;

export function isAligned(d: Date): boolean {
  return d.getTime() % (SLOT_MIN * 60_000) === 0; // UTC+5 offset is a whole number of slots
}

/** Minutes as hours for people: 720 → "12 ч", 90 → "1,5 ч". Time is stored in minutes, shown in hours. */
export function fmtHours(minutes: number): string {
  return `${hoursNumber(minutes)} ч`;
}

/** Just the number of hours, for table cells that already say "часы". */
export function hoursNumber(minutes: number): string {
  return (minutes / 60).toLocaleString("ru-RU", { maximumFractionDigits: 2 });
}

/** Minutes between two moments (lesson length). */
export const minutesBetween = (a: Date, b: Date) => Math.round((b.getTime() - a.getTime()) / 60_000);

export function minutesToTime(m: number): string {
  return `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
}
