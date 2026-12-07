import { test } from "node:test";
import assert from "node:assert/strict";
import { addDays, localParts, parseLocal, startOfWeek, weekdayOf } from "./time";
import { generateGroupSlots, overlaps } from "./schedule";
import { computeBalance } from "./balance";
import { layoutLanes } from "./grid";

test("parseLocal treats input as Almaty time (UTC+5)", () => {
  assert.equal(parseLocal("2026-12-07", "10:00").toISOString(), "2026-12-07T05:00:00.000Z");
});

test("localParts round-trips across UTC midnight", () => {
  const d = parseLocal("2026-12-08", "02:15"); // 21:15 UTC the previous day
  assert.deepEqual(localParts(d), { date: "2026-12-08", time: "02:15", weekday: 2, minutes: 135 });
});

test("weekday and week start", () => {
  assert.equal(weekdayOf("2026-12-07"), 1); // Monday
  assert.equal(weekdayOf("2026-12-13"), 7); // Sunday
  assert.equal(startOfWeek("2026-12-13"), "2026-12-07");
  assert.equal(addDays("2026-12-31", 1), "2027-01-01");
});

test("group slots: first lesson on the start date, then on chosen weekdays", () => {
  // Starts Wednesday, meets Mon/Wed/Fri
  const slots = generateGroupSlots({ firstDate: "2026-12-09", startTime: "19:00", durationMin: 90, weekdays: [1, 3, 5], lessonCount: 5 });
  assert.deepEqual(slots.map((s) => localParts(s.startsAt).date), ["2026-12-09", "2026-12-11", "2026-12-14", "2026-12-16", "2026-12-18"]);
  assert.equal(slots[0].endsAt.getTime() - slots[0].startsAt.getTime(), 90 * 60_000);
  assert.equal(localParts(slots[4].startsAt).time, "19:00");
});

test("group slots: start date off-pattern is still the first lesson", () => {
  const slots = generateGroupSlots({ firstDate: "2026-12-08", startTime: "10:00", durationMin: 60, weekdays: [1], lessonCount: 2 });
  assert.deepEqual(slots.map((s) => localParts(s.startsAt).date), ["2026-12-08", "2026-12-14"]);
});

test("overlap detection", () => {
  const a = { startsAt: parseLocal("2026-12-07", "10:00"), endsAt: parseLocal("2026-12-07", "11:00") };
  const b = { startsAt: parseLocal("2026-12-07", "11:00"), endsAt: parseLocal("2026-12-07", "12:00") };
  const c = { startsAt: parseLocal("2026-12-07", "10:30"), endsAt: parseLocal("2026-12-07", "10:45") };
  assert.equal(overlaps(a, b), false); // back-to-back is fine
  assert.equal(overlaps(a, c), true);
});

test("balance: used, scheduled, refunds, excused, cancelled, trial", () => {
  const now = parseLocal("2026-12-10", "12:00");
  const past = parseLocal("2026-12-09", "12:00");
  const future = parseLocal("2026-12-11", "12:00");
  const b = computeBalance(
    {
      sales: [{ theoryClasses: 10, drivingClasses: 8 }, { theoryClasses: 0, drivingClasses: 2 }],
      refunds: [{ theoryClasses: 0, drivingClasses: 3 }],
      attendances: [
        { status: "PRESENT", lesson: { type: "THEORY", status: "SCHEDULED", endsAt: past } },
        { status: "ABSENT", lesson: { type: "THEORY", status: "SCHEDULED", endsAt: past } },
        { status: "EXCUSED", lesson: { type: "THEORY", status: "SCHEDULED", endsAt: past } },
        { status: "EXPECTED", lesson: { type: "THEORY", status: "CANCELLED", endsAt: past } },
        { status: "EXPECTED", lesson: { type: "THEORY", status: "SCHEDULED", endsAt: future } },
        { status: "EXPECTED", lesson: { type: "DRIVING", status: "SCHEDULED", endsAt: future } },
        { status: "PRESENT", lesson: { type: "TRIAL", status: "SCHEDULED", endsAt: past } },
      ],
    },
    now,
  );
  assert.deepEqual(b.theory, { purchased: 10, refunded: 0, used: 2, scheduled: 1, remaining: 8, available: 7 });
  assert.deepEqual(b.driving, { purchased: 10, refunded: 3, used: 0, scheduled: 1, remaining: 7, available: 6 });
});

test("lanes: overlapping blocks share the column, separate clusters reset", () => {
  const placed = layoutLanes([
    { id: "a", start: 600, end: 660 },
    { id: "b", start: 630, end: 690 },
    { id: "c", start: 665, end: 700 }, // fits in lane 0 after a
    { id: "d", start: 720, end: 780 }, // new cluster
  ]);
  const by = Object.fromEntries(placed.map((p) => [p.id, [p.lane, p.lanes]]));
  assert.deepEqual(by, { a: [0, 2], b: [1, 2], c: [0, 2], d: [0, 1] });
});
