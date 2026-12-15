// «Доплатит до»: the day a client promised to pay the rest of an order. Pure — used by the server and the forms.
import { isHoliday } from "./pay";
import { addDays, fmtDate, parseLocal, weekdayOf } from "./time";

/** A group that starts within this many days counts as «about to start»: its debtors are brought up. */
export const GROUP_WARN_DAYS = 2;

/** A day somebody is at the desk to take the money: a working day of the branch and not a holiday. */
export const isPayDay = (day: string, workDays: number[]): boolean => workDays.includes(weekdayOf(day)) && !isHoliday(day);

export const dayText = (day: string): string => fmtDate(parseLocal(day, "12:00"));

/** The latest day a debt may be promised for: the group's first lesson, while it is still ahead. */
export interface DueCap { day: string; group: string }

/**
 * Why a promised day cannot be taken, in the manager's words, or null when it can.
 * There is no general limit ahead — a client may honestly say «летом»; only the past, a day off and the
 * start of the client's own group stand in the way.
 */
export function dueDayError(o: { day: string | null; today: string; workDays: number[]; cap?: DueCap | null }): string | null {
  const { day } = o;
  if (!day || !/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(Date.parse(`${day}T00:00:00Z`))) return "Укажите, до какого дня клиент доплатит — спросите его";
  if (day < o.today) return "День доплаты не может быть в прошлом";
  if (!isPayDay(day, o.workDays)) return `${dayText(day)} — нерабочий день филиала: выберите день, когда оплату есть кому принять`;
  if (o.cap && o.cap.day >= o.today && day > o.cap.day) return `Группа «${o.cap.group}» начинается ${dayText(o.cap.day)} — доплата нужна не позже этого дня`;
  return null;
}

export type DueState = "NONE" | "MISSING" | "AHEAD" | "TODAY" | "OVERDUE";

/** Where a debt stands against its promised day. `days`: until the day (AHEAD) or past it (OVERDUE). */
export function dueState(o: { due: number; dueDay: string | null }, today: string): { state: DueState; days: number } {
  if (o.due <= 0) return { state: "NONE", days: 0 };
  if (!o.dueDay) return { state: "MISSING", days: 0 };
  const days = Math.round((Date.parse(`${o.dueDay}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
  return days === 0 ? { state: "TODAY", days: 0 } : days > 0 ? { state: "AHEAD", days } : { state: "OVERDUE", days: -days };
}

export function dueLabel(o: { due: number; dueDay: string | null }, today: string): string {
  const { state, days } = dueState(o, today);
  if (state === "NONE") return "";
  if (state === "MISSING") return "день доплаты не указан";
  if (state === "TODAY") return "доплата сегодня";
  if (state === "OVERDUE") return `доплата просрочена на ${days} дн. (обещал ${dayText(o.dueDay!)})`;
  return `доплатит до ${dayText(o.dueDay!)}`;
}

/** A debtor's group: already running, starting within the warning days, or still far off (null). */
export function groupRisk(firstLessonDay: string | null, today: string): "STARTED" | "SOON" | null {
  if (!firstLessonDay) return null;
  if (firstLessonDay <= today) return "STARTED";
  return firstLessonDay <= addDays(today, GROUP_WARN_DAYS) ? "SOON" : null;
}

/**
 * How loudly a debt asks for a person, lowest first: 0 the group already runs, 1 it starts within the
 * warning days, 2 the promised day has passed, 3 it is today, 4 the day is later than the group's start,
 * 5 a prepayment without a day, 6 nothing to do yet. Up to 3 is «needs attention now».
 */
export function debtRank(o: { due: number; paid: number; dueDay: string | null; groupDay: string | null }, today: string): number {
  const risk = groupRisk(o.groupDay, today);
  const { state } = dueState(o, today);
  if (risk === "STARTED") return 0;
  if (risk === "SOON") return 1;
  if (state === "OVERDUE") return 2;
  if (state === "TODAY") return 3;
  if (o.dueDay && o.groupDay && o.dueDay > o.groupDay) return 4;
  return state === "MISSING" && o.paid > 0 ? 5 : 6;
}
export const URGENT_RANK = 3;

/** The first pay day on or after `day`. */
export function nextPayDay(day: string, workDays: number[]): string {
  let d = day;
  for (let i = 0; i < 14 && !isPayDay(d, workDays); i++) d = addDays(d, 1);
  return d;
}
