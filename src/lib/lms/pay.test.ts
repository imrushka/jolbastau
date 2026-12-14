import { test } from "node:test";
import assert from "node:assert/strict";
import { commissionOf, monthDays, monthPay, termsOn, weekPay, type PayFacts, type PayTerms } from "./pay";

const TERMS: PayTerms[] = [{ fromDay: "2026-12-01", commissionBp: 600, shiftRate: 1500, weekPlan: 300_000, weekBonus: 10_000, monthPlan: 1_000_000, monthBonus: 50_000 }];
const facts = (payments: [string, number][], shifts: [string, number][] = []): PayFacts => ({
  payments: payments.map(([day, amount]) => ({ day, amount })),
  shifts: shifts.map(([day, minutes]) => ({ day, minutes })),
});

test("6% of every payment: the prepayment and the rest alike", () => {
  const m = monthPay(facts([["2026-12-08", 10_000], ["2026-12-09", 139_900]]), TERMS, "2026-12", "2026-12-31");
  assert.equal(m.sales, 149_900);
  assert.equal(m.commission, 600 + 8_394);
  assert.equal(commissionOf(149_900, 600), 8_994);
});

test("prepayment in one week, the rest in the next: two weekly plans, one monthly plan", () => {
  // Week 7–13 Dec gets 200 000, week 14–20 Dec gets 250 000: neither reaches 300 000, the month sees 450 000.
  const f = facts([["2026-12-13", 200_000], ["2026-12-14", 250_000]]);
  const m = monthPay(f, TERMS, "2026-12", "2026-12-31");
  const [w2, w3] = [m.weeks[1], m.weeks[2]];
  assert.deepEqual([w2.from, w2.to, w2.sales, w2.reached], ["2026-12-07", "2026-12-13", 200_000, false]);
  assert.deepEqual([w3.from, w3.to, w3.sales, w3.reached], ["2026-12-14", "2026-12-20", 250_000, false]);
  assert.equal(m.sales, 450_000);
  assert.equal(m.weekBonuses, 0);
  // The same money inside one week reaches that week's plan.
  const one = monthPay(facts([["2026-12-14", 200_000], ["2026-12-15", 250_000]]), TERMS, "2026-12", "2026-12-31");
  assert.equal(one.weeks[2].bonus, 10_000);
  assert.equal(one.weekBonuses, 10_000);
  assert.equal(one.sales, 450_000);
});

test("month plan reached: the bonus joins the month's total", () => {
  const f = facts([["2026-12-02", 400_000], ["2026-12-16", 600_000]], [["2026-12-02", 540], ["2026-12-03", 480]]);
  const m = monthPay(f, TERMS, "2026-12", "2026-12-31");
  assert.equal(m.reached, true);
  assert.equal(m.bonus, 50_000);
  assert.equal(m.weekBonuses, 20_000);
  assert.equal(m.shiftMinutes, 1_020);
  assert.equal(m.shiftPay, 13_500 + 12_000);
  assert.equal(m.total, 60_000 + 25_500 + 20_000 + 50_000);
});

test("a week across two months is paid whole; each month counts its own days", () => {
  // Mon 30 Nov – Sun 6 Dec. Terms start on 1 Dec, so the 30 Nov payment brings no commission.
  const f = facts([["2026-11-30", 100_000], ["2026-12-01", 250_000]], [["2026-11-30", 600], ["2026-12-05", 600]]);
  const dec = monthPay(f, TERMS, "2026-12", "2026-12-31");
  const w = dec.weeks[0];
  assert.deepEqual([w.from, w.to, w.crossesMonth, w.endsInMonth], ["2026-11-30", "2026-12-06", true, true]);
  assert.equal(w.sales, 350_000);
  assert.equal(w.bonus, 10_000);
  assert.equal(w.commission, 15_000);
  assert.equal(w.shiftPay, 15_000);
  assert.equal(dec.sales, 250_000);
  assert.equal(dec.shiftMinutes, 600);
  // The week ends in December, so November's total does not carry its bonus.
  const nov = monthPay(f, TERMS, "2026-11", "2026-12-31");
  assert.equal(nov.weeks.at(-1)!.endsInMonth, false);
  assert.equal(nov.weekBonuses, 0);
  assert.equal(nov.sales, 100_000);
});

test("a refund takes its share back and can drop the period under the plan", () => {
  const f = facts([["2026-12-14", 320_000], ["2026-12-16", -50_000]]);
  const w = weekPay(f, TERMS, "2026-12-14", "2026-12-31");
  assert.equal(w.sales, 270_000);
  assert.equal(w.commission, 19_200 - 3_000);
  assert.equal(w.reached, false);
});

test("new terms apply from their day on", () => {
  const terms: PayTerms[] = [...TERMS, { ...TERMS[0], fromDay: "2026-12-15", commissionBp: 700, shiftRate: 2000 }];
  assert.equal(termsOn(terms, "2026-12-14")!.commissionBp, 600);
  assert.equal(termsOn(terms, "2026-12-15")!.commissionBp, 700);
  assert.equal(termsOn(terms, "2026-11-30"), null);
  const w = weekPay(facts([["2026-12-14", 100_000], ["2026-12-15", 100_000]], [["2026-12-14", 60], ["2026-12-15", 60]]), terms, "2026-12-14", "2026-12-31");
  assert.equal(w.commission, 6_000 + 7_000);
  assert.equal(w.shiftPay, 1_500 + 2_000);
});

test("open and closed periods; no plan, no bonus", () => {
  const w = weekPay(facts([["2026-12-14", 500_000]]), TERMS, "2026-12-14", "2026-12-16");
  assert.deepEqual([w.open, w.current, w.reached, w.total], [true, true, true, 30_000 + 10_000]);
  const none = weekPay(facts([["2026-12-14", 500_000]]), [{ ...TERMS[0], weekPlan: 0 }], "2026-12-14", "2026-12-21");
  assert.deepEqual([none.open, none.plan, none.bonus], [false, 0, 0]);
  assert.deepEqual(monthDays("2026-02"), { first: "2026-02-01", last: "2026-02-28" });
  assert.equal(monthPay(facts([]), TERMS, "2026-12", "2026-12-14").weeks.length, 5);
});
