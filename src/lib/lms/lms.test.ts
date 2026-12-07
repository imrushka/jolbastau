import { test } from "node:test";
import assert from "node:assert/strict";
import { addDays, localParts, parseLocal, startOfWeek, weekdayOf } from "./time";
import { generateGroupSlots, overlaps, teacherWarning } from "./schedule";
import { computeBalance } from "./balance";
import { layoutLanes } from "./grid";
import { freeTrialRooms, rosterCovers, trialHeatmap, withinBranchHours } from "./availability";
import { isAligned } from "./time";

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

test("balance: only submitted cards deduct; present and absent count, excused/cancelled/trial don't", () => {
  const card = parseLocal("2026-12-09", "12:00");
  const b = computeBalance({
    sales: [{ theoryClasses: 10, drivingClasses: 8 }, { theoryClasses: 0, drivingClasses: 2 }],
    refunds: [{ theoryClasses: 0, drivingClasses: 3 }],
    attendances: [
      { status: "PRESENT", lesson: { type: "THEORY", status: "SCHEDULED", cardSubmittedAt: card } },
      { status: "ABSENT", lesson: { type: "THEORY", status: "SCHEDULED", cardSubmittedAt: card } },
      { status: "EXCUSED", lesson: { type: "THEORY", status: "SCHEDULED", cardSubmittedAt: card } },
      { status: "EXPECTED", lesson: { type: "THEORY", status: "CANCELLED", cardSubmittedAt: null } },
      { status: "EXPECTED", lesson: { type: "THEORY", status: "SCHEDULED", cardSubmittedAt: null } }, // ended or upcoming, no card yet
      { status: "EXPECTED", lesson: { type: "DRIVING", status: "SCHEDULED", cardSubmittedAt: null } },
      { status: "PRESENT", lesson: { type: "TRIAL", status: "SCHEDULED", cardSubmittedAt: card } },
    ],
  });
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

const at = (d: string, t: string, min: number) => {
  const startsAt = parseLocal(d, t);
  return { startsAt, endsAt: new Date(startsAt.getTime() + min * 60_000) };
};
const branch = { opensAt: "09:00", closesAt: "13:00", workDays: [1, 2, 3, 4, 5] };

test("30-minute alignment", () => {
  assert.equal(isAligned(parseLocal("2026-12-07", "10:30")), true);
  assert.equal(isAligned(parseLocal("2026-12-07", "10:15")), false);
});

test("branch hours: weekday, opening hours, no spill past closing", () => {
  assert.equal(withinBranchHours(branch, at("2026-12-07", "09:00", 60)), true);
  assert.equal(withinBranchHours(branch, at("2026-12-07", "12:30", 60)), false); // ends 13:30
  assert.equal(withinBranchHours(branch, at("2026-12-07", "08:30", 30)), false);
  assert.equal(withinBranchHours(branch, at("2026-12-12", "10:00", 30)), false); // Saturday
});

test("roster window must cover the whole slot", () => {
  const roster = [{ teacherId: "t1", weekday: 1, startTime: "10:00", endTime: "11:00" }];
  assert.equal(rosterCovers(roster, "t1", at("2026-12-07", "10:30", 30)), true);
  assert.equal(rosterCovers(roster, "t1", at("2026-12-07", "10:45", 30)), false);
  assert.equal(rosterCovers(roster, "t1", at("2026-12-08", "10:30", 30)), false); // Tuesday
});

test("trial rooms are offered by priority, busy ones skipped", () => {
  const rooms = [{ id: "b", trialPriority: 2 }, { id: "a", trialPriority: 1 }, { id: "c", trialPriority: 3 }];
  const busy = [{ teacherId: null, roomId: "a", ...at("2026-12-07", "10:00", 90) }];
  assert.deepEqual(freeTrialRooms(rooms, busy, at("2026-12-07", "10:30", 30)), ["b", "c"]);
});

test("heatmap = min(free roster teachers, free trial rooms); full cells disappear", () => {
  const roster = [
    { teacherId: "t1", weekday: 1, startTime: "09:00", endTime: "11:00" },
    { teacherId: "t2", weekday: 1, startTime: "10:00", endTime: "11:00" },
  ];
  const rooms = [{ id: "r1", trialPriority: 1 }, { id: "r2", trialPriority: 2 }];
  const busy = [
    { teacherId: "t1", roomId: "r1", ...at("2026-12-07", "10:30", 30) }, // a trial already booked
  ];
  const map = trialHeatmap({ days: ["2026-12-07"], branch, roster, rooms, busy, now: parseLocal("2026-12-07", "08:00") });
  const row = map.get("2026-12-07")!;
  const count = (t: string) => row.get(Number(t.slice(0, 2)) * 60 + Number(t.slice(3)))?.count ?? 0;
  assert.equal(count("09:00"), 1); // only t1 on roster
  assert.equal(count("10:00"), 2); // t1 + t2, two rooms
  assert.equal(count("10:30"), 1); // t1 busy, r1 busy → t2 in r2
  assert.equal(count("11:00"), 0); // nobody on roster → no tile
  // In the past → no tile
  const later = trialHeatmap({ days: ["2026-12-07"], branch, roster, rooms, busy: [], now: parseLocal("2026-12-07", "10:10") });
  assert.equal(later.get("2026-12-07")!.has(600), false);
  assert.equal(later.get("2026-12-07")!.get(630)?.count, 2);
});



test("teacher warning: 7 days before start, danger once started, none when assigned", () => {
  const now = parseLocal("2026-12-08", "12:00");
  const start = (d: string) => parseLocal(d, "19:00");
  assert.equal(teacherWarning({ teacherId: null, firstLessonAt: start("2026-12-16") }, now), null); // 8 days
  assert.equal(teacherWarning({ teacherId: null, firstLessonAt: start("2026-12-15") }, now)?.level, "warn"); // 7 days
  assert.match(teacherWarning({ teacherId: null, firstLessonAt: start("2026-12-11") }, now)!.text, /через 3 дня/);
  assert.match(teacherWarning({ teacherId: null, firstLessonAt: start("2026-12-09") }, now)!.text, /завтра/);
  assert.equal(teacherWarning({ teacherId: null, firstLessonAt: start("2026-12-01") }, now)?.level, "danger");
  assert.equal(teacherWarning({ teacherId: "t", firstLessonAt: start("2026-12-09") }, now), null);
});
