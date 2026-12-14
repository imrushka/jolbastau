/**
 * What a staff member earns: a share of the money received on their own sales, pay for the
 * hours of their shifts, and bonuses for reaching the plan of a calendar week and of a
 * calendar month. Pure arithmetic over days ("YYYY-MM-DD", Almaty) — no database here.
 *
 * A week is Monday–Sunday and is counted whole, also when it crosses two months: that is how
 * it is paid. A month is counted by its own days. So a prepayment on the last days of one week
 * and the rest of the money in the next week land in two weekly plans but, inside one month,
 * in the same monthly plan.
 */
import { addDays, startOfWeek } from "./time";

export interface PayTerms {
  /** First day these terms apply. */
  fromDay: string;
  /** Hundredths of a percent: 600 = 6%. */
  commissionBp: number;
  /** Tenge per hour of a shift. */
  shiftRate: number;
  weekPlan: number;
  weekBonus: number;
  monthPlan: number;
  monthBonus: number;
}

export interface PayFacts {
  /** Money received on the person's sales; a refund is negative. */
  payments: { day: string; amount: number }[];
  shifts: { day: string; minutes: number }[];
}

/** The terms in force on a day: the latest ones that started on or before it. */
export function termsOn(terms: PayTerms[], day: string): PayTerms | null {
  let best: PayTerms | null = null;
  for (const t of terms) if (t.fromDay <= day && (!best || t.fromDay > best.fromDay)) best = t;
  return best;
}

/** Rounded per payment and per shift, so any split into weeks adds up to the same total. */
export const commissionOf = (amount: number, bp: number) => Math.round((amount * bp) / 10_000);
export const shiftPayOf = (minutes: number, rate: number) => Math.round((minutes * rate) / 60);

export interface PaySlice {
  /** First and last day, both included. */
  from: string;
  to: string;
  /** Money received on the person's sales in these days. */
  sales: number;
  payments: number;
  commission: number;
  shiftMinutes: number;
  shiftDays: number;
  shiftPay: number;
  /** Plan and bonus of this period; 0 when there is none. */
  plan: number;
  bonusSize: number;
  reached: boolean;
  /** The bonus earned: `bonusSize` once the plan is reached. */
  bonus: number;
  /** The period has not ended yet. */
  open: boolean;
}

function slice(facts: PayFacts, terms: PayTerms[], from: string, to: string, kind: "week" | "month", today: string): PaySlice {
  let sales = 0, payments = 0, commission = 0, shiftMinutes = 0, shiftDays = 0, shiftPay = 0;
  for (const p of facts.payments) {
    if (p.day < from || p.day > to) continue;
    sales += p.amount;
    payments += 1;
    commission += commissionOf(p.amount, termsOn(terms, p.day)?.commissionBp ?? 0);
  }
  for (const s of facts.shifts) {
    if (s.day < from || s.day > to || s.minutes <= 0) continue;
    shiftMinutes += s.minutes;
    shiftDays += 1;
    shiftPay += shiftPayOf(s.minutes, termsOn(terms, s.day)?.shiftRate ?? 0);
  }
  // The plan is the one in force when the period closes.
  const t = termsOn(terms, to);
  const plan = (kind === "week" ? t?.weekPlan : t?.monthPlan) ?? 0;
  const bonusSize = plan > 0 ? ((kind === "week" ? t?.weekBonus : t?.monthBonus) ?? 0) : 0;
  const reached = plan > 0 && sales >= plan;
  return { from, to, sales, payments, commission, shiftMinutes, shiftDays, shiftPay, plan, bonusSize, reached, bonus: reached ? bonusSize : 0, open: today <= to };
}

export interface WeekPay extends PaySlice {
  /** What is paid for this week: share of sales, shifts and the weekly bonus. */
  total: number;
  /** The week ends inside the month on screen, so its bonus counts in that month's total. */
  endsInMonth: boolean;
  /** Part of the week belongs to a neighbouring month. */
  crossesMonth: boolean;
  current: boolean;
}

export interface MonthPay extends PaySlice {
  /** "YYYY-MM". */
  key: string;
  weeks: WeekPay[];
  /** Weekly bonuses of the weeks that end in this month. */
  weekBonuses: number;
  /** Share of sales + shifts + weekly bonuses + the monthly bonus. */
  total: number;
}

export function monthDays(key: string): { first: string; last: string } {
  const first = `${key}-01`;
  const nextFirst = `${addDays(`${key}-28`, 4).slice(0, 7)}-01`;
  return { first, last: addDays(nextFirst, -1) };
}

export function weekPay(facts: PayFacts, terms: PayTerms[], monday: string, today: string, monthKey?: string): WeekPay {
  const sunday = addDays(monday, 6);
  const s = slice(facts, terms, monday, sunday, "week", today);
  return {
    ...s,
    total: s.commission + s.shiftPay + s.bonus,
    endsInMonth: monthKey ? sunday.slice(0, 7) === monthKey : true,
    crossesMonth: monday.slice(0, 7) !== sunday.slice(0, 7),
    current: monday <= today && today <= sunday,
  };
}

export function monthPay(facts: PayFacts, terms: PayTerms[], key: string, today: string): MonthPay {
  const { first, last } = monthDays(key);
  const s = slice(facts, terms, first, last, "month", today);
  const weeks: WeekPay[] = [];
  for (let monday = startOfWeek(first); monday <= last; monday = addDays(monday, 7)) weeks.push(weekPay(facts, terms, monday, today, key));
  const weekBonuses = weeks.reduce((sum, w) => sum + (w.endsInMonth ? w.bonus : 0), 0);
  return { ...s, key, weeks, weekBonuses, total: s.commission + s.shiftPay + weekBonuses + s.bonus };
}

/** 600 → "6", 650 → "6,5". */
export const fmtPct = (bp: number) => (bp / 100).toLocaleString("ru-RU", { maximumFractionDigits: 2 });

/** Days a person may fill in themself: the current month and the week before this one (it is paid after it ends), up to today. */
export function ownShiftWindow(today: string): { from: string; to: string } {
  const lastWeek = addDays(startOfWeek(today), -7);
  const monthStart = `${today.slice(0, 7)}-01`;
  return { from: lastWeek < monthStart ? lastWeek : monthStart, to: today };
}

/** Shifts are entered on a 15-minute grid and last at least half an hour. */
export const SHIFT_STEP = 15;
export const SHIFT_MIN_LENGTH = 30;
