import { prisma } from "@/lib/prisma";
import { commissionOf, monthDays, monthPay, termsOn, type MonthPay, type PayTerms } from "./pay";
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

export interface PayView {
  month: MonthPay;
  /** Every version of the person's terms, oldest first. */
  terms: (PayTerms & { id: string })[];
  /** The terms in force today, or on the month's last day for a month that is over. */
  current: PayTerms | null;
  /** Money received on the person's sales in the weeks on screen. */
  payments: PayRow[];
  shifts: Map<string, { fromMin: number; toMin: number }>;
  /** The whole weeks that cover the month. */
  from: string;
  to: string;
  today: string;
}

/** A person's month: what came in on their sales, their shifts, and what that earns under their terms. */
export async function loadPay(userId: string, key: string, today = todayLocal()): Promise<PayView> {
  const { first, last } = monthDays(key);
  const from = startOfWeek(first);
  const to = addDays(startOfWeek(last), 6);
  const [terms, payments, shifts] = await Promise.all([
    prisma.payTerms.findMany({ where: { userId }, orderBy: { fromDay: "asc" } }),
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
    terms, key, today,
  );
  return {
    month, terms, current: termsOn(terms, today < last ? (today > first ? today : first) : last), payments: rows,
    shifts: new Map(shifts.map((s) => [s.day, { fromMin: s.fromMin, toMin: s.toMin }])), from, to, today,
  };
}
