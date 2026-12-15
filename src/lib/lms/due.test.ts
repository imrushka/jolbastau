import { test } from "node:test";
import assert from "node:assert/strict";
import { debtRank, dueDayError, dueLabel, dueState, groupRisk, isPayDay, nextPayDay } from "./due";

const MON_SAT = [1, 2, 3, 4, 5, 6];
const today = "2026-12-16"; // Wednesday

test("a promised day is today or later, on a working day of the branch", () => {
  assert.equal(dueDayError({ day: "2026-12-16", today, workDays: MON_SAT }), null);
  assert.equal(dueDayError({ day: "2027-07-05", today, workDays: MON_SAT }), null, "no limit ahead: «летом» is fine");
  assert.match(dueDayError({ day: "2026-12-15", today, workDays: MON_SAT })!, /в прошлом/);
  assert.match(dueDayError({ day: "2026-12-20", today, workDays: MON_SAT })!, /нерабочий/); // Sunday
  assert.match(dueDayError({ day: null, today, workDays: MON_SAT })!, /спросите/);
  assert.match(dueDayError({ day: "2026-13-40", today, workDays: MON_SAT })!, /спросите/);
});

test("the three holidays are days off for payments too", () => {
  assert.equal(isPayDay("2026-12-31", MON_SAT), false);
  assert.equal(isPayDay("2027-01-01", MON_SAT), false);
  assert.equal(isPayDay("2027-03-08", MON_SAT), false);
  assert.equal(isPayDay("2026-12-30", MON_SAT), true);
  assert.equal(nextPayDay("2026-12-31", MON_SAT), "2027-01-02");
  assert.equal(nextPayDay("2026-12-20", MON_SAT), "2026-12-21");
});

test("an offline course is paid by the day its group starts — while that day is still ahead", () => {
  const cap = { day: "2026-12-21", group: "Группа 3" };
  assert.equal(dueDayError({ day: "2026-12-21", today, workDays: MON_SAT, cap }), null);
  assert.match(dueDayError({ day: "2026-12-22", today, workDays: MON_SAT, cap })!, /Группа 3.*не позже/);
  // The group already runs: the limit can no longer be met, so it does not block — the debt is flagged instead.
  assert.equal(dueDayError({ day: "2026-12-22", today, workDays: MON_SAT, cap: { day: "2026-12-10", group: "Группа 2" } }), null);
});

test("where a debt stands against its day", () => {
  assert.deepEqual(dueState({ due: 0, dueDay: "2026-12-01" }, today), { state: "NONE", days: 0 });
  assert.deepEqual(dueState({ due: 5000, dueDay: null }, today), { state: "MISSING", days: 0 });
  assert.deepEqual(dueState({ due: 5000, dueDay: "2026-12-16" }, today), { state: "TODAY", days: 0 });
  assert.deepEqual(dueState({ due: 5000, dueDay: "2026-12-19" }, today), { state: "AHEAD", days: 3 });
  assert.deepEqual(dueState({ due: 5000, dueDay: "2026-12-12" }, today), { state: "OVERDUE", days: 4 });
  assert.match(dueLabel({ due: 5000, dueDay: "2026-12-12" }, today), /просрочена на 4 дн/);
});

test("debtors of a group are brought up two days before it starts and while it runs", () => {
  assert.equal(groupRisk("2026-12-19", today), null);
  assert.equal(groupRisk("2026-12-18", today), "SOON");
  assert.equal(groupRisk("2026-12-17", today), "SOON");
  assert.equal(groupRisk("2026-12-16", today), "STARTED");
  assert.equal(groupRisk("2026-12-01", today), "STARTED");
  assert.equal(groupRisk(null, today), null);
});

test("which debts need a person now", () => {
  const d = { due: 5000, paid: 1000, dueDay: "2026-12-30", groupDay: null as string | null };
  assert.equal(debtRank({ ...d, groupDay: "2026-12-10" }, today), 0, "the group runs");
  assert.equal(debtRank({ ...d, groupDay: "2026-12-18" }, today), 1, "the group starts in two days");
  assert.equal(debtRank({ ...d, dueDay: "2026-12-14" }, today), 2, "the promised day has passed");
  assert.equal(debtRank({ ...d, dueDay: today }, today), 3);
  assert.equal(debtRank({ ...d, groupDay: "2026-12-25" }, today), 4, "promised for after the group's start");
  assert.equal(debtRank({ ...d, dueDay: null }, today), 5, "a prepayment without a day");
  assert.equal(debtRank({ ...d, dueDay: null, paid: 0 }, today), 6, "nothing paid, nothing promised");
  assert.equal(debtRank(d, today), 6);
});
