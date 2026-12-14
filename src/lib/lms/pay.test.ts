import { test } from "node:test";
import assert from "node:assert/strict";
import { commissionOf, hourRate, isHoliday, isMonthKey, isWeekKey, monthDays, monthNorm, monthPay, ownShiftWindow, payWeekOf, payWeeks, termsOn, weekPay, type PayFacts, type PayPlan, type PayTerms } from "./pay";
import { addDays, weekdayOf } from "./time";

// 6% of sales; 400 000 ₸ a month for 12-hour shifts, Monday to Saturday.
const TERMS: PayTerms[] = [{ fromDay: "2026-12-01", commissionBp: 600, salary: 400_000, normMinutes: 720, normDays: [1, 2, 3, 4, 5, 6] }];
const week = (monday: string, target = 300_000, cashBonus = 10_000): PayPlan => ({ period: monday, target, cashBonus, raisedBp: 0 });
// Pay weeks of December: 1–7, 8–14, 15–21, 22–31. The last one has no plan here.
const PLANS: PayPlan[] = [week("2026-12-01"), week("2026-12-08"), week("2026-12-15"), { period: "2026-12", target: 1_000_000, cashBonus: 50_000, raisedBp: 0 }];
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

test("the month's four pay weeks: 1–7, 8–14, 15–21, 22 to the last day", () => {
  assert.deepEqual(payWeeks("2026-12"), [
    { from: "2026-12-01", to: "2026-12-07" }, { from: "2026-12-08", to: "2026-12-14" },
    { from: "2026-12-15", to: "2026-12-21" }, { from: "2026-12-22", to: "2026-12-31" },
  ]);
  assert.deepEqual(payWeeks("2027-02").at(-1), { from: "2027-02-22", to: "2027-02-28" });
  assert.deepEqual(payWeekOf("2026-12-14"), { from: "2026-12-08", to: "2026-12-14" });
  assert.deepEqual(payWeekOf("2026-12-31"), { from: "2026-12-22", to: "2026-12-31" });
  // The weeks make up the month exactly: sales, share, shifts and the total without the month-end part.
  const f = facts([["2026-12-01", 100_000], ["2026-12-07", 33_333], ["2026-12-08", 250_010], ["2026-12-21", 77_777], ["2026-12-22", 5_000], ["2026-12-31", 400_000]], [["2026-12-03", 720], ["2026-12-14", 600], ["2026-12-30", 720]]);
  const m = monthPay(f, TERMS, PLANS, "2026-12", "2026-12-31");
  assert.equal(m.weeks.length, 4);
  assert.deepEqual(m.weeks.map((w) => w.sales), [133_333, 250_010, 77_777, 405_000]);
  assert.equal(m.weeks.reduce((s, w) => s + w.sales, 0), m.sales);
  assert.equal(m.weeks.reduce((s, w) => s + w.commission, 0), m.commission);
  assert.equal(m.weeks.reduce((s, w) => s + w.shiftPay, 0), m.shiftPay);
  assert.equal(m.weeks.reduce((s, w) => s + w.total, 0) + m.monthEnd, m.total);
});

test("prepayment in one week, the rest in the next: two weekly plans, one monthly plan", () => {
  // 1–7 Dec gets 200 000, 8–14 Dec gets 250 000: neither reaches 300 000, the month sees 450 000.
  const f = facts([["2026-12-07", 200_000], ["2026-12-08", 250_000]]);
  const m = monthPay(f, TERMS, PLANS, "2026-12", "2026-12-31");
  const [w1, w2] = [m.weeks[0], m.weeks[1]];
  assert.deepEqual([w1.from, w1.to, w1.period, w1.sales, w1.reached], ["2026-12-01", "2026-12-07", "2026-12-01", 200_000, false]);
  assert.deepEqual([w2.from, w2.to, w2.period, w2.sales, w2.reached], ["2026-12-08", "2026-12-14", "2026-12-08", 250_000, false]);
  assert.equal(m.sales, 450_000);
  assert.equal(m.weekBonuses, 0);
  // The same money inside one week reaches that week's plan.
  const one = monthPay(facts([["2026-12-08", 200_000], ["2026-12-09", 250_000]]), TERMS, PLANS, "2026-12", "2026-12-31");
  assert.equal(one.weeks[1].bonus, 10_000);
  assert.equal(one.weekBonuses, 10_000);
  assert.equal(one.sales, 450_000);
});

test("a plan belongs to its own period: a week without one has no bonus, whatever came in", () => {
  // 22–31 Dec has no plan in PLANS.
  const m = monthPay(facts([["2026-12-15", 400_000], ["2026-12-22", 900_000]]), TERMS, PLANS, "2026-12", "2026-12-31");
  assert.deepEqual([m.weeks[2].plan, m.weeks[2].bonus], [300_000, 10_000]);
  assert.deepEqual([m.weeks[3].plan, m.weeks[3].reached, m.weeks[3].bonus], [0, false, 0]);
  assert.equal(m.weekBonuses, 10_000);
  // No plans at all: nothing but the share of sales.
  const bare = monthPay(facts([["2026-12-15", 400_000]]), TERMS, [], "2026-12", "2026-12-31");
  assert.deepEqual([bare.plan, bare.bonus, bare.raise, bare.weekBonuses, bare.total], [0, 0, 0, 0, 24_000]);
});

test("month plan with a fixed bonus: it joins the month's total", () => {
  // 2 Dec is in the first week, 16 Dec in the third: both reach their weekly 300 000.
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

  // A payment of the next month belongs to that month's plan, not this one's.
  const edge = monthPay(facts([["2026-12-31", 1_500_000], ["2027-01-02", 100_000]]), TERMS, plans, "2026-12", "2027-01-05");
  assert.equal(edge.raise, 30_000);
  assert.equal(monthPay(facts([["2026-12-31", 1_500_000], ["2027-01-02", 100_000]]), TERMS, plans, "2027-01", "2027-01-05").raise, 0);
  // A raise and a fixed bonus can go together.
  const both = monthPay(facts([["2026-12-03", 1_500_000]]), TERMS, [{ ...plans[0], cashBonus: 20_000 }], "2026-12", "2026-12-31");
  assert.equal(both.monthEnd, 20_000 + 30_000);
});

test("the salary is earned by the hour: a full month by the norm is the salary to the tenge", () => {
  // November 2026: 25 Monday–Saturday days, no holidays.
  assert.deepEqual(monthNorm(TERMS[0], "2026-11"), { shifts: 25, minutes: 25 * 720 });
  const terms: PayTerms[] = [{ ...TERMS[0], fromDay: "2026-01-01" }];
  assert.equal(hourRate(terms[0], "2026-11"), 400_000 / 300);
  const full = daysOf("2026-11", [1, 2, 3, 4, 5, 6]).map((d): [string, number] => [d, 720]);
  const m = monthPay(facts([], full), terms, [], "2026-11", "2026-11-30");
  assert.equal(m.shiftDays, 25);
  assert.equal(m.shiftPay, 400_000);
  // Weeks add up to the month: the running total is rounded, not each day.
  const feb = daysOf("2027-02", [1, 2, 3, 4, 5, 6]).map((d): [string, number] => [d, 720]);
  const f = monthPay(facts([], feb), terms, [], "2027-02", "2027-02-28");
  assert.equal(monthNorm(terms[0], "2027-02").shifts, 24);
  assert.equal(f.shiftPay, 400_000);
  assert.equal(f.weeks.reduce((s, w) => s + w.shiftPay, 0), 400_000);
  // One shift, three shifts, half a shift in a 24-shift month (16 666,67 each).
  assert.equal(monthPay(facts([], feb.slice(0, 1)), terms, [], "2027-02", "2027-02-28").shiftPay, 16_667);
  assert.equal(monthPay(facts([], feb.slice(0, 3)), terms, [], "2027-02", "2027-02-28").shiftPay, 50_000);
  assert.equal(monthPay(facts([], [["2027-02-01", 360]]), terms, [], "2027-02", "2027-02-28").shiftPay, 8_333);
  // A Sunday on top of the norm is paid at the same hour rate.
  assert.equal(monthPay(facts([], [...feb, ["2027-02-07", 720]]), terms, [], "2027-02", "2027-02-28").shiftPay, 416_667);
});

test("holidays — 31 December, 1 January, 8 March — are outside the norm and raise the hour's worth", () => {
  assert.deepEqual([isHoliday("2026-12-31"), isHoliday("2027-01-01"), isHoliday("2027-03-08"), isHoliday("2026-12-16"), isHoliday("2027-01-02")], [true, true, true, false, false]);
  // December 2026 has 27 Monday–Saturday days; the 31st is a Thursday, so the norm is 26.
  assert.equal(monthNorm(TERMS[0], "2026-12").shifts, 26);
  assert.equal(Math.round(hourRate(TERMS[0], "2026-12")), 1_282);
  // January 2027: 26 such days, the 1st is a Friday → 25. March 2027: 27, the 8th is a Monday → 26.
  assert.equal(monthNorm(TERMS[0], "2027-01").shifts, 25);
  assert.equal(monthNorm(TERMS[0], "2027-03").shifts, 26);
  // Every working day of December without the holiday is the whole salary.
  const work = daysOf("2026-12", [1, 2, 3, 4, 5, 6]).filter((d) => !isHoliday(d)).map((d): [string, number] => [d, 720]);
  assert.equal(monthPay(facts([], work), TERMS, [], "2026-12", "2026-12-31").shiftPay, 400_000);
  // Started on the 2nd (terms from that day): the 1st is not paid, 25 shifts of 26.
  const from2: PayTerms[] = [{ ...TERMS[0], fromDay: "2026-12-02" }];
  assert.equal(monthPay(facts([], work), from2, [], "2026-12", "2026-12-31").shiftPay, 384_615);
  // A shift worked on the holiday is paid on top, at the same hour rate.
  assert.equal(monthPay(facts([], [...work, ["2026-12-31", 720]]), TERMS, [], "2026-12", "2026-12-31").shiftPay, 415_385);
  // A holiday on a weekday outside the person's norm changes nothing.
  assert.equal(monthNorm({ normMinutes: 720, normDays: [6, 7] }, "2026-12").shifts, 8);
});

test("a week never leaves its month; the last one runs to the month's end", () => {
  const terms: PayTerms[] = [{ ...TERMS[0], fromDay: "2026-11-01" }];
  // 30 Nov is the last day of November's fourth week; 1 Dec opens December's first.
  const f = facts([["2026-11-30", 100_000], ["2026-12-01", 250_000]], [["2026-11-30", 720], ["2026-12-05", 720]]);
  const nov = monthPay(f, terms, [week("2026-11-22", 90_000, 7_000)], "2026-11", "2026-12-31");
  const last = nov.weeks[3];
  assert.deepEqual([last.from, last.to, last.sales, last.bonus], ["2026-11-22", "2026-11-30", 100_000, 7_000]);
  // November has 25 norm shifts, 16 000 each.
  assert.equal(last.shiftPay, 16_000);
  assert.equal(last.total, 6_000 + 16_000 + 7_000);
  assert.deepEqual([nov.sales, nov.shiftPay, nov.weekBonuses, nov.total], [100_000, 16_000, 7_000, 29_000]);
  const dec = monthPay(f, terms, PLANS, "2026-12", "2026-12-31");
  const w = dec.weeks[0];
  assert.deepEqual([w.from, w.to, w.sales, w.reached], ["2026-12-01", "2026-12-07", 250_000, false]);
  // December has 26 norm shifts (15 384,62 each).
  assert.equal(w.shiftPay, 15_385);
  assert.equal(w.total, 15_000 + 15_385);
  assert.equal(dec.total, 15_000 + 15_385);
  // Before the terms start nothing is earned.
  assert.equal(monthPay(f, TERMS, PLANS, "2026-11", "2026-12-31").total, 0);
});

test("a refund takes its share back and can drop the period under the plan", () => {
  const f = facts([["2026-12-15", 320_000], ["2026-12-17", -50_000]]);
  const w = weekPay(f, TERMS, PLANS, "2026-12-15", "2026-12-31");
  assert.equal(w.sales, 270_000);
  assert.equal(w.commission, 19_200 - 3_000);
  assert.equal(w.reached, false);
});

test("new terms apply from their day on", () => {
  const terms: PayTerms[] = [...TERMS, { ...TERMS[0], fromDay: "2026-12-15", commissionBp: 700, salary: 540_000 }];
  assert.equal(termsOn(terms, "2026-12-14")!.commissionBp, 600);
  assert.equal(termsOn(terms, "2026-12-15")!.commissionBp, 700);
  assert.equal(termsOn(terms, "2026-11-30"), null);
  const m = monthPay(facts([["2026-12-14", 100_000], ["2026-12-15", 100_000]], [["2026-12-14", 720], ["2026-12-15", 720]]), terms, [], "2026-12", "2026-12-31");
  const w = { commission: m.commission, shiftPay: m.shiftPay };
  assert.equal(w.commission, 6_000 + 7_000);
  // 400 000 ÷ 26 for the first day, 540 000 ÷ 26 for the second; rounded on the running total.
  assert.equal(w.shiftPay, 36_154);
});

test("open and closed periods; period keys; the days a person may fill in", () => {
  const w = weekPay(facts([["2026-12-15", 500_000]]), TERMS, PLANS, "2026-12-15", "2026-12-16");
  assert.deepEqual([w.open, w.current, w.reached, w.total], [true, true, true, 30_000 + 10_000]);
  const none = weekPay(facts([["2026-12-15", 500_000]]), TERMS, [], "2026-12-15", "2026-12-22");
  assert.deepEqual([none.open, none.current, none.plan, none.bonus], [false, false, 0, 0]);
  assert.deepEqual(monthDays("2026-02"), { first: "2026-02-01", last: "2026-02-28" });
  assert.equal(monthPay(facts([]), TERMS, PLANS, "2026-12", "2026-12-14").weeks.length, 4);
  assert.deepEqual(
    [isMonthKey("2026-12"), isMonthKey("2026-13"), isWeekKey("2026-12-15"), isWeekKey("2026-12-22"), isWeekKey("2026-12-14"), isWeekKey("2026-12"), isWeekKey("2026-13-01")],
    [true, false, true, true, false, false, false],
  );
  // Own shifts: the current month; in its first week also the last week of the month before.
  assert.deepEqual(ownShiftWindow("2026-12-15"), { from: "2026-12-01", to: "2026-12-15" });
  assert.deepEqual(ownShiftWindow("2027-01-05"), { from: "2026-12-22", to: "2027-01-05" });
  assert.deepEqual(ownShiftWindow("2027-01-08"), { from: "2027-01-01", to: "2027-01-08" });
});
