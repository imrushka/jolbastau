import { test } from "node:test";
import assert from "node:assert/strict";
import { commissionOf, hourRate, isMonthKey, isWeekKey, monthDays, monthNorm, monthPay, termsOn, weekPay, type PayFacts, type PayPlan, type PayTerms } from "./pay";
import { addDays, weekdayOf } from "./time";

// 6% of sales; 400 000 ₸ a month for 12-hour shifts, Monday to Saturday.
const TERMS: PayTerms[] = [{ fromDay: "2026-12-01", commissionBp: 600, salary: 400_000, normMinutes: 720, normDays: [1, 2, 3, 4, 5, 6] }];
const week = (monday: string, target = 300_000, cashBonus = 10_000): PayPlan => ({ period: monday, target, cashBonus, raisedBp: 0 });
const PLANS: PayPlan[] = [week("2026-11-30"), week("2026-12-07"), week("2026-12-14"), { period: "2026-12", target: 1_000_000, cashBonus: 50_000, raisedBp: 0 }];
const facts = (payments: [string, number][], shifts: [string, number][] = []): PayFacts => ({
  payments: payments.map(([day, amount]) => ({ day, amount })),
  shifts: shifts.map(([day, minutes]) => ({ day, minutes })),
});
/** Every day of the month that falls on one of the weekdays. */
const daysOf = (key: string, weekdays: number[]) => {
  const { first, last } = monthDays(key);
  const out: string[] = [];
  for (let d = first; d <= last; d = addDays(d, 1)) if (weekdays.includes(weekdayOf(d))) out.push(d);
  return out;
};

test("6% of every payment: the prepayment and the rest alike", () => {
  const m = monthPay(facts([["2026-12-08", 10_000], ["2026-12-09", 139_900]]), TERMS, PLANS, "2026-12", "2026-12-31");
  assert.equal(m.sales, 149_900);
  assert.equal(m.commission, 600 + 8_394);
  assert.equal(commissionOf(149_900, 600), 8_994);
});

test("prepayment in one week, the rest in the next: two weekly plans, one monthly plan", () => {
  // Week 7–13 Dec gets 200 000, week 14–20 Dec gets 250 000: neither reaches 300 000, the month sees 450 000.
  const f = facts([["2026-12-13", 200_000], ["2026-12-14", 250_000]]);
  const m = monthPay(f, TERMS, PLANS, "2026-12", "2026-12-31");
  const [w2, w3] = [m.weeks[1], m.weeks[2]];
  assert.deepEqual([w2.from, w2.to, w2.sales, w2.reached], ["2026-12-07", "2026-12-13", 200_000, false]);
  assert.deepEqual([w3.from, w3.to, w3.sales, w3.reached], ["2026-12-14", "2026-12-20", 250_000, false]);
  assert.equal(m.sales, 450_000);
  assert.equal(m.weekBonuses, 0);
  // The same money inside one week reaches that week's plan.
  const one = monthPay(facts([["2026-12-14", 200_000], ["2026-12-15", 250_000]]), TERMS, PLANS, "2026-12", "2026-12-31");
  assert.equal(one.weeks[2].bonus, 10_000);
  assert.equal(one.weekBonuses, 10_000);
  assert.equal(one.sales, 450_000);
});

test("a plan belongs to its own period: a week without one has no bonus, whatever came in", () => {
  // 21–27 Dec has no plan in PLANS.
  const m = monthPay(facts([["2026-12-15", 400_000], ["2026-12-22", 900_000]]), TERMS, PLANS, "2026-12", "2026-12-31");
  assert.deepEqual([m.weeks[2].plan, m.weeks[2].bonus], [300_000, 10_000]);
  assert.deepEqual([m.weeks[3].plan, m.weeks[3].reached, m.weeks[3].bonus], [0, false, 0]);
  assert.equal(m.weekBonuses, 10_000);
  // No plans at all: nothing but the share of sales.
  const bare = monthPay(facts([["2026-12-15", 400_000]]), TERMS, [], "2026-12", "2026-12-31");
  assert.deepEqual([bare.plan, bare.bonus, bare.raise, bare.weekBonuses, bare.total], [0, 0, 0, 0, 24_000]);
});

test("month plan with a fixed bonus: it joins the month's total", () => {
  const f = facts([["2026-12-02", 400_000], ["2026-12-16", 600_000]]);
  const m = monthPay(f, TERMS, PLANS, "2026-12", "2026-12-31");
  assert.equal(m.reached, true);
  assert.equal(m.bonus, 50_000);
  assert.equal(m.weekBonuses, 20_000);
  assert.equal(m.monthEnd, 50_000);
  assert.equal(m.total, 60_000 + 20_000 + 50_000);
});

test("month plan with a raise: 1,5 млн in the month turns 6% into 8% on every payment of that month", () => {
  const plans: PayPlan[] = [{ period: "2026-12", target: 1_500_000, cashBonus: 0, raisedBp: 800 }];
  const before = monthPay(facts([["2026-12-03", 500_000], ["2026-12-10", 322_010]]), TERMS, plans, "2026-12", "2026-12-14");
  assert.equal(before.commission, 30_000 + 19_321);
  assert.deepEqual([before.reached, before.raise, before.monthEnd], [false, 0, 0]);
  // What reaching the plan would add on the money already in.
  assert.equal(before.raiseSize, 10_000 + 6_440);
  assert.equal(before.total, 49_321);

  const after = monthPay(facts([["2026-12-03", 500_000], ["2026-12-10", 322_010], ["2026-12-20", 700_000]]), TERMS, plans, "2026-12", "2026-12-31");
  assert.equal(after.reached, true);
  assert.equal(after.commission, 30_000 + 19_321 + 42_000);
  assert.equal(after.raise, 10_000 + 6_440 + 14_000);
  // The month's share of sales is exactly 8% of each payment.
  assert.equal(after.commission + after.raise, 40_000 + 25_761 + 56_000);
  // The weeks are still paid at 6%; the difference comes at the month's end.
  assert.equal(after.weeks.reduce((s, w) => s + w.commission, 0), after.commission);
  assert.equal(after.monthEnd, after.raise);

  // A payment of a neighbouring month in the same week is not raised.
  const edge = monthPay(facts([["2026-12-31", 1_500_000], ["2027-01-02", 100_000]]), TERMS, plans, "2026-12", "2027-01-05");
  assert.equal(edge.raise, 30_000);
  // A raise and a fixed bonus can go together.
  const both = monthPay(facts([["2026-12-03", 1_500_000]]), TERMS, [{ ...plans[0], cashBonus: 20_000 }], "2026-12", "2026-12-31");
  assert.equal(both.monthEnd, 20_000 + 30_000);
});

test("the salary is earned by the hour: a full month by the norm is the salary to the tenge", () => {
  assert.deepEqual(monthNorm(TERMS[0], "2026-12"), { shifts: 27, minutes: 27 * 720 });
  assert.equal(Math.round(hourRate(TERMS[0], "2026-12")), 1_235);
  const full = daysOf("2026-12", [1, 2, 3, 4, 5, 6]).map((d): [string, number] => [d, 720]);
  const m = monthPay(facts([], full), TERMS, [], "2026-12", "2026-12-31");
  assert.equal(m.shiftDays, 27);
  assert.equal(m.shiftPay, 400_000);
  // December's weeks all start in December except the first one, which has no shift on 30 Nov here.
  assert.equal(m.weeks.reduce((s, w) => s + w.shiftPay, 0), 400_000);
  // One shift, three shifts: rounded on the running total.
  assert.equal(monthPay(facts([], full.slice(0, 1)), TERMS, [], "2026-12", "2026-12-31").shiftPay, 14_815);
  assert.equal(monthPay(facts([], full.slice(0, 3)), TERMS, [], "2026-12", "2026-12-31").shiftPay, 44_444);
  // A Sunday on top of the norm is paid at the same hour rate.
  assert.equal(monthPay(facts([], [...full, ["2026-12-13", 720]]), TERMS, [], "2026-12", "2026-12-31").shiftPay, 414_815);
  // A short month has fewer shifts, so each is worth more: February 2027 has 24.
  assert.equal(monthNorm(TERMS[0], "2027-02").shifts, 24);
  assert.equal(monthPay(facts([], [["2027-02-01", 720]]), TERMS, [], "2027-02", "2027-02-28").shiftPay, 16_667);
  assert.equal(monthPay(facts([], [["2027-02-01", 360]]), TERMS, [], "2027-02", "2027-02-28").shiftPay, 8_333);
});

test("a week across two months is paid whole; each month counts its own days", () => {
  const terms: PayTerms[] = [{ ...TERMS[0], fromDay: "2026-11-01" }];
  // Mon 30 Nov – Sun 6 Dec. November has 25 norm shifts (16 000 each), December 27.
  const f = facts([["2026-11-30", 100_000], ["2026-12-01", 250_000]], [["2026-11-30", 720], ["2026-12-05", 720]]);
  const dec = monthPay(f, terms, PLANS, "2026-12", "2026-12-31");
  const w = dec.weeks[0];
  assert.deepEqual([w.from, w.to, w.period, w.crossesMonth, w.endsInMonth], ["2026-11-30", "2026-12-06", "2026-11-30", true, true]);
  assert.equal(w.sales, 350_000);
  assert.equal(w.bonus, 10_000);
  assert.equal(w.commission, 21_000);
  assert.equal(w.shiftPay, 16_000 + 14_815);
  assert.equal(w.total, 21_000 + 30_815 + 10_000);
  assert.equal(dec.sales, 250_000);
  assert.equal(dec.shiftPay, 14_815);
  // The week ends in December, so November's total does not carry its bonus.
  const nov = monthPay(f, terms, PLANS, "2026-11", "2026-12-31");
  assert.equal(nov.weeks.at(-1)!.endsInMonth, false);
  assert.equal(nov.weekBonuses, 0);
  assert.equal(nov.sales, 100_000);
  assert.equal(nov.shiftPay, 16_000);
  // Before the terms start nothing is earned.
  assert.equal(monthPay(f, TERMS, PLANS, "2026-11", "2026-12-31").total, 0);
});

test("a refund takes its share back and can drop the period under the plan", () => {
  const f = facts([["2026-12-14", 320_000], ["2026-12-16", -50_000]]);
  const w = weekPay(f, TERMS, PLANS, "2026-12-14", "2026-12-31");
  assert.equal(w.sales, 270_000);
  assert.equal(w.commission, 19_200 - 3_000);
  assert.equal(w.reached, false);
});

test("new terms apply from their day on", () => {
  const terms: PayTerms[] = [...TERMS, { ...TERMS[0], fromDay: "2026-12-15", commissionBp: 700, salary: 540_000 }];
  assert.equal(termsOn(terms, "2026-12-14")!.commissionBp, 600);
  assert.equal(termsOn(terms, "2026-12-15")!.commissionBp, 700);
  assert.equal(termsOn(terms, "2026-11-30"), null);
  const w = weekPay(facts([["2026-12-14", 100_000], ["2026-12-15", 100_000]], [["2026-12-14", 720], ["2026-12-15", 720]]), terms, [], "2026-12-14", "2026-12-31");
  assert.equal(w.commission, 6_000 + 7_000);
  // 400 000 ÷ 27 for the first day, 540 000 ÷ 27 for the second.
  assert.equal(w.shiftPay, 14_815 + 20_000);
});

test("open and closed periods; period keys", () => {
  const w = weekPay(facts([["2026-12-14", 500_000]]), TERMS, PLANS, "2026-12-14", "2026-12-16");
  assert.deepEqual([w.open, w.current, w.reached, w.total], [true, true, true, 30_000 + 10_000]);
  const none = weekPay(facts([["2026-12-14", 500_000]]), TERMS, [], "2026-12-14", "2026-12-21");
  assert.deepEqual([none.open, none.plan, none.bonus], [false, 0, 0]);
  assert.deepEqual(monthDays("2026-02"), { first: "2026-02-01", last: "2026-02-28" });
  assert.equal(monthPay(facts([]), TERMS, PLANS, "2026-12", "2026-12-14").weeks.length, 5);
  assert.deepEqual([isMonthKey("2026-12"), isMonthKey("2026-13"), isWeekKey("2026-12-14"), isWeekKey("2026-12-15"), isWeekKey("2026-12")], [true, false, true, false, false]);
});
