import { prisma } from "@/lib/prisma";
import { commissionOf, monthDays, monthPay, termsOn, type MonthPay, type PayPlan, type PayTerms } from "./pay";
import { addDays, parseLocal, startOfWeek, todayLocal } from "./time";

export interface PayRow {
  id: string;
  day: string;
  at: Date;
  amount: number;
  commission: number;
  saleId: string;
  student: string;
  what: string | null;
}

export interface PayoutRow {
  id: string;
  /** A week's Monday, or the month ("YYYY-MM") for the month-end part. */
  period: string;
  amount: number;
  paidDay: string;
  note: string | null;
}

export interface PayView {
  month: MonthPay;
  /** Every version of the person's terms, oldest first. */
  terms: (PayTerms & { id: string })[];
  /** The terms in force today, or on the month's last day for a month that is over. */
  current: PayTerms | null;
  /** The plans of the month and of its weeks, where set. */
  plans: PayPlan[];
  /** Money already handed over for the weeks on screen and for the month's end. */
  payouts: PayoutRow[];
  /** Money received on the person's sales in the weeks on screen. */
  payments: PayRow[];
  shifts: Map<string, { fromMin: number; toMin: number }>;
  /** The whole weeks that cover the month. */
  from: string;
  to: string;
  today: string;
}

/** A person's month: what came in on their sales, their shifts, and what that earns under their terms and plans. */
export async function loadPay(userId: string, key: string, today = todayLocal()): Promise<PayView> {
  const { first, last } = monthDays(key);
  const from = startOfWeek(first);
  const to = addDays(startOfWeek(last), 6);
  const periods = [key];
  for (let monday = from; monday <= to; monday = addDays(monday, 7)) periods.push(monday);
  // Shifts of both months a border week touches: a day is paid from its own month's running total.
  const shiftsFrom = `${from.slice(0, 7)}-01`;
  const shiftsTo = monthDays(to.slice(0, 7)).last;
  const [terms, plans, payouts, payments, shifts] = await Promise.all([
    prisma.payTerms.findMany({ where: { userId }, orderBy: { fromDay: "asc" } }),
    prisma.payPlan.findMany({ where: { userId, period: { in: periods } } }),
    prisma.payout.findMany({ where: { userId, period: { in: periods } }, orderBy: [{ paidDay: "asc" }, { createdAt: "asc" }] }),
    prisma.payment.findMany({
      where: { cancelledAt: null, sale: { managerId: userId }, createdAt: { gte: parseLocal(from, "00:00"), lt: parseLocal(addDays(to, 1), "00:00") } },
      include: { sale: { select: { id: true, packageName: true, student: { select: { name: true } } } } },
      orderBy: { createdAt: "asc" },
    }),
    prisma.shift.findMany({ where: { userId, day: { gte: shiftsFrom, lte: shiftsTo } } }),
  ]);
  const rows: PayRow[] = payments.map((p) => {
    const day = todayLocal(p.createdAt);
    return { id: p.id, day, at: p.createdAt, amount: p.amount, commission: commissionOf(p.amount, termsOn(terms, day)?.commissionBp ?? 0), saleId: p.sale.id, student: p.sale.student.name, what: p.sale.packageName };
  });
  const month = monthPay(
    { payments: rows.map((r) => ({ day: r.day, amount: r.amount })), shifts: shifts.map((s) => ({ day: s.day, minutes: s.toMin - s.fromMin })) },
    terms, plans, key, today,
  );
  return {
    month, terms, plans, current: termsOn(terms, today < last ? (today > first ? today : first) : last), payments: rows,
    payouts: payouts.map((p) => ({ id: p.id, period: p.period, amount: p.amount, paidDay: p.paidDay, note: p.note })),
    shifts: new Map(shifts.filter((s) => s.day >= from && s.day <= to).map((s) => [s.day, { fromMin: s.fromMin, toMin: s.toMin }])), from, to, today,
  };
}
