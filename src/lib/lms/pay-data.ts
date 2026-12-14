import { prisma } from "@/lib/prisma";
import { commissionOf, monthDays, monthPay, payWeeks, termsOn, type MonthPay, type PayPlan, type PayTerms } from "./pay";
import { addDays, parseLocal, todayLocal } from "./time";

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
  /** A pay week's first day, or the month ("YYYY-MM") for the month-end part. */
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
  /** The plans of the month and of its four weeks, where set. */
  plans: PayPlan[];
  /** Money already handed over for the weeks on screen and for the month's end. */
  payouts: PayoutRow[];
  /** Money received on the person's sales in the month. */
  payments: PayRow[];
  shifts: Map<string, { fromMin: number; toMin: number }>;
  /** The month's first and last day. */
  from: string;
  to: string;
  today: string;
}

/** A person's month: what came in on their sales, their shifts, and what that earns under their terms and plans. */
export async function loadPay(userId: string, key: string, today = todayLocal()): Promise<PayView> {
  const { first: from, last: to } = monthDays(key);
  const periods = [key, ...payWeeks(key).map((w) => w.from)];
  const [terms, plans, payouts, payments, shifts] = await Promise.all([
    prisma.payTerms.findMany({ where: { userId }, orderBy: { fromDay: "asc" } }),
    prisma.payPlan.findMany({ where: { userId, period: { in: periods } } }),
    prisma.payout.findMany({ where: { userId, period: { in: periods } }, orderBy: [{ paidDay: "asc" }, { createdAt: "asc" }] }),
    prisma.payment.findMany({
      where: { cancelledAt: null, sale: { managerId: userId }, createdAt: { gte: parseLocal(from, "00:00"), lt: parseLocal(addDays(to, 1), "00:00") } },
      include: { sale: { select: { id: true, packageName: true, student: { select: { name: true } } } } },
      orderBy: { createdAt: "asc" },
    }),
    prisma.shift.findMany({ where: { userId, day: { gte: from, lte: to } } }),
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
    month, terms, plans, current: termsOn(terms, today < to ? (today > from ? today : from) : to), payments: rows,
    payouts: payouts.map((p) => ({ id: p.id, period: p.period, amount: p.amount, paidDay: p.paidDay, note: p.note })),
    shifts: new Map(shifts.map((s) => [s.day, { fromMin: s.fromMin, toMin: s.toMin }])), from, to, today,
  };
}
