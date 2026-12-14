/**
 * What a staff member earns: a share of the money received on their own sales, pay for the
 * hours of their shifts, and bonuses for reaching the plan of a calendar week and of a
 * calendar month. Pure arithmetic over days ("YYYY-MM-DD", Almaty) — no database here.
 *
 * A week is Monday–Sunday and is counted whole, also when it crosses two months: that is how
 * it is paid. A month is counted by its own days. So a prepayment on the last days of one week
 * and the rest of the money in the next week land in two weekly plans but, inside one month,
 * in the same monthly plan.
 *
 * Shifts are paid from a monthly salary: the salary is what a full month of shifts by the norm
 * earns (say, 12 hours on each of Monday–Saturday), so one hour is worth salary ÷ the month's
 * norm of hours — a little more in a short month, a little less in a long one.
 *
 * Plans are set by hand for each period and belong to that period only. A weekly plan pays a
 * fixed amount once it is reached. A monthly plan can pay a fixed amount, or raise the share of
 * sales for every payment of that month (6% → 8%), or both.
 */
import { addDays, startOfWeek, weekdayOf } from "./time";

export interface PayTerms {
  /** First day these terms apply. */
  fromDay: string;
  /** Hundredths of a percent: 600 = 6%. */
  commissionBp: number;
  /** Tenge for a full month of shifts by the norm. */
  salary: number;
  /** The norm: one shift of this many minutes… */
  normMinutes: number;
  /** …on each of these ISO weekdays (1 = Monday … 7 = Sunday). */
  normDays: number[];
}

export interface PayPlan {
  /** "YYYY-MM" for a month, the Monday for a week. */
  period: string;
  /** Money to receive on the person's sales in the period. */
  target: number;
  /** Paid on top once the target is reached. */
  cashBonus: number;
  /** Month only: the share every payment of the month is counted at once the target is reached. 0 = no raise. */
  raisedBp: number;
}

export interface PayFacts {
  /** Money received on the person's sales; a refund is negative. */
  payments: { day: string; amount: number }[];
  shifts: { day: string; minutes: number }[];
}

/** The terms in force on a day: the latest ones that started on or before it. */
export function termsOn<T extends { fromDay: string }>(terms: T[], day: string): T | null {
  let best: T | null = null;
  for (const t of terms) if (t.fromDay <= day && (!best || t.fromDay > best.fromDay)) best = t;
  return best;
}

/** Rounded per payment, so any split into weeks adds up to the same total. */
export const commissionOf = (amount: number, bp: number) => Math.round((amount * bp) / 10_000);

export function monthDays(key: string): { first: string; last: string } {
  const first = `${key}-01`;
  const nextFirst = `${addDays(`${key}-28`, 4).slice(0, 7)}-01`;
  return { first, last: addDays(nextFirst, -1) };
}

/** A month's norm under the terms: how many shifts and how many minutes the salary stands for. */
export function monthNorm(t: Pick<PayTerms, "normMinutes" | "normDays">, key: string): { shifts: number; minutes: number } {
  const { first, last } = monthDays(key);
  let shifts = 0;
  for (let d = first; d <= last; d = addDays(d, 1)) if (t.normDays.includes(weekdayOf(d))) shifts++;
  return { shifts, minutes: shifts * t.normMinutes };
}

/** Tenge for one hour of a shift in that month (not rounded). */
export function hourRate(t: PayTerms | null, key: string): number {
  if (!t || t.salary <= 0) return 0;
  const { minutes } = monthNorm(t, key);
  return minutes > 0 ? (t.salary * 60) / minutes : 0;
}

/**
 * What each day's shift earns. Rounded on the month's running total, so a full month by the norm
 * adds up to the salary to the tenge, and weeks add up to the month.
 */
export function shiftPayByDay(shifts: PayFacts["shifts"], terms: PayTerms[]): Map<string, number> {
  const out = new Map<string, number>();
  const running = new Map<string, { exact: number; paid: number }>();
  for (const s of [...shifts].sort((a, b) => (a.day < b.day ? -1 : 1))) {
    if (s.minutes <= 0) continue;
    const key = s.day.slice(0, 7);
    const acc = running.get(key) ?? { exact: 0, paid: 0 };
    acc.exact += (hourRate(termsOn(terms, s.day), key) * s.minutes) / 60;
    // A hair of tolerance keeps float noise from tipping a whole-tenge total the wrong way.
    const upTo = Math.round(acc.exact + 1e-6);
    out.set(s.day, (out.get(s.day) ?? 0) + upTo - acc.paid);
    acc.paid = upTo;
    running.set(key, acc);
  }
  return out;
}

export interface PaySlice {
  /** First and last day, both included. */
  from: string;
  to: string;
  /** Money received on the person's sales in these days. */
  sales: number;
  payments: number;
  /** The share of sales at the ordinary percent. */
  commission: number;
  shiftMinutes: number;
  shiftDays: number;
  shiftPay: number;
  /** The plan of this period; 0 when none is set. */
  plan: number;
  /** The fixed bonus promised for the plan. */
  bonusSize: number;
  reached: boolean;
  /** The fixed bonus earned: `bonusSize` once the plan is reached. */
  bonus: number;
  /** The period has not ended yet. */
  open: boolean;
}

function slice(facts: PayFacts, terms: PayTerms[], shiftPay: Map<string, number>, plan: PayPlan | undefined, from: string, to: string, today: string): PaySlice {
  let sales = 0, payments = 0, commission = 0, shiftMinutes = 0, shiftDays = 0, pay = 0;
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
  }
  for (const [day, amount] of shiftPay) if (day >= from && day <= to) pay += amount;
  const target = plan && plan.target > 0 ? plan.target : 0;
  const bonusSize = target > 0 ? plan!.cashBonus : 0;
  const reached = target > 0 && sales >= target;
  return { from, to, sales, payments, commission, shiftMinutes, shiftDays, shiftPay: pay, plan: target, bonusSize, reached, bonus: reached ? bonusSize : 0, open: today <= to };
}

export interface WeekPay extends PaySlice {
  /** The Monday: the week's key for plans and payouts. */
  period: string;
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
  /** The raised share of the month's plan (800 = 8%); 0 when the plan has none. */
  raisedBp: number;
  /** What the raise adds on the month's sales so far — earned only once the plan is reached. */
  raiseSize: number;
  /** The raise earned: `raiseSize` once the plan is reached. */
  raise: number;
  /** Paid at the end of the month on top of the weeks: the monthly bonus and the raise. */
  monthEnd: number;
  /** Share of sales + shifts + weekly bonuses + the month-end part. */
  total: number;
}

const planOf = (plans: PayPlan[], period: string) => plans.find((p) => p.period === period);

export function weekPay(facts: PayFacts, terms: PayTerms[], plans: PayPlan[], monday: string, today: string, monthKey?: string, shiftPay = shiftPayByDay(facts.shifts, terms)): WeekPay {
  const sunday = addDays(monday, 6);
  const s = slice(facts, terms, shiftPay, planOf(plans, monday), monday, sunday, today);
  return {
    ...s,
    period: monday,
    total: s.commission + s.shiftPay + s.bonus,
    endsInMonth: monthKey ? sunday.slice(0, 7) === monthKey : true,
    crossesMonth: monday.slice(0, 7) !== sunday.slice(0, 7),
    current: monday <= today && today <= sunday,
  };
}

export function monthPay(facts: PayFacts, terms: PayTerms[], plans: PayPlan[], key: string, today: string): MonthPay {
  const { first, last } = monthDays(key);
  const shiftPay = shiftPayByDay(facts.shifts, terms);
  const plan = planOf(plans, key);
  const s = slice(facts, terms, shiftPay, plan, first, last, today);
  const weeks: WeekPay[] = [];
  for (let monday = startOfWeek(first); monday <= last; monday = addDays(monday, 7)) weeks.push(weekPay(facts, terms, plans, monday, today, key, shiftPay));
  const weekBonuses = weeks.reduce((sum, w) => sum + (w.endsInMonth ? w.bonus : 0), 0);
  // The raise: every payment of the month counted again at the higher share; the difference is paid at the month's end.
  const raisedBp = s.plan > 0 ? (plan?.raisedBp ?? 0) : 0;
  let raiseSize = 0;
  if (raisedBp > 0) {
    for (const p of facts.payments) {
      if (p.day < first || p.day > last) continue;
      const base = termsOn(terms, p.day)?.commissionBp ?? 0;
      if (raisedBp > base) raiseSize += commissionOf(p.amount, raisedBp) - commissionOf(p.amount, base);
    }
  }
  const raise = s.reached ? raiseSize : 0;
  const monthEnd = s.bonus + raise;
  return { ...s, key, weeks, weekBonuses, raisedBp, raiseSize, raise, monthEnd, total: s.commission + s.shiftPay + weekBonuses + monthEnd };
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

/** "2026-12" or a Monday "2026-12-14": what a plan or a payout is for. */
export const isMonthKey = (s: string) => /^\d{4}-(0[1-9]|1[0-2])$/.test(s);
export const isWeekKey = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && weekdayOf(s) === 1;
