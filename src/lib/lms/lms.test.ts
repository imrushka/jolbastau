import { test } from "node:test";
import assert from "node:assert/strict";
import { addDays, localParts, parseLocal, startOfWeek, weekdayOf } from "./time";
import { overlaps, planLessons, planMinutes, planProblems, teacherWarning, THEORY_COURSE_MIN } from "./schedule";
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

test("course plan: 12 hours as equal lessons on chosen weekdays", () => {
  // From Wednesday, Mon/Wed/Fri at 19:00 for 2 hours → 6 lessons
  const days = [1, 3, 5].map((weekday) => ({ weekday, startTime: "19:00", minutes: 120 }));
  const plan = planLessons({ fromDate: "2026-12-09", days, minutes: THEORY_COURSE_MIN });
  assert.deepEqual(plan.map((l) => l.date), ["2026-12-09", "2026-12-11", "2026-12-14", "2026-12-16", "2026-12-18", "2026-12-21"]);
  assert.equal(planMinutes(plan), 720);
  assert.deepEqual(planProblems(plan, 720), []);
});

test("course plan: different length per weekday, last lesson cut to what is left, holidays skipped", () => {
  const days = [
    { weekday: 2, startTime: "18:30", minutes: 90 },
    { weekday: 6, startTime: "10:00", minutes: 180 },
  ];
  // Tue 8 Dec is the start; Sat 12 Dec is a day off. 300 min = 90 + 90 + 120 (cut from 180).
  const plan = planLessons({ fromDate: "2026-12-07", days, minutes: 300, skip: ["2026-12-12"] });
  assert.deepEqual(plan, [
    { date: "2026-12-08", startTime: "18:30", minutes: 90 },
    { date: "2026-12-15", startTime: "18:30", minutes: 90 },
    { date: "2026-12-19", startTime: "10:00", minutes: 120 },
  ]);
});

test("course plan: two lessons on one day keep their order; nothing to place gives nothing", () => {
  const days = [
    { weekday: 7, startTime: "14:00", minutes: 120 },
    { weekday: 7, startTime: "10:00", minutes: 120 },
  ];
  const plan = planLessons({ fromDate: "2026-12-13", days, minutes: 360 });
  assert.deepEqual(plan.map((l) => `${l.date} ${l.startTime} ${l.minutes}`), ["2026-12-13 10:00 120", "2026-12-13 14:00 120", "2026-12-20 10:00 120"]);
  assert.deepEqual(planLessons({ fromDate: "2026-12-13", days: [], minutes: 360 }), []);
  assert.deepEqual(planLessons({ fromDate: "2026-12-13", days, minutes: 0 }), []);
});

test("course plan problems: grid, own overlaps and the course budget", () => {
  const ok = { date: "2026-12-14", startTime: "19:00", minutes: 120 };
  assert.match(planProblems([{ ...ok, minutes: 45 }], 720)[0], /кратна 30/);
  assert.match(planProblems([{ ...ok, startTime: "19:10" }], 720)[0], /:00 или :30/);
  assert.match(planProblems([ok, { ...ok, startTime: "20:30" }], 720)[0], /пересекаются/);
  assert.match(planProblems([ok, { ...ok, date: "2026-12-15" }], 180)[0], /осталось только 3 ч/);
  assert.match(planProblems([], 720)[0], /ни одного/);
  assert.deepEqual(planProblems([ok, { ...ok, startTime: "21:00", minutes: 30 }], 720), []); // back-to-back is fine
});

test("overlap detection", () => {
  const a = { startsAt: parseLocal("2026-12-07", "10:00"), endsAt: parseLocal("2026-12-07", "11:00") };
  const b = { startsAt: parseLocal("2026-12-07", "11:00"), endsAt: parseLocal("2026-12-07", "12:00") };
  const c = { startsAt: parseLocal("2026-12-07", "10:30"), endsAt: parseLocal("2026-12-07", "10:45") };
  assert.equal(overlaps(a, b), false); // back-to-back is fine
  assert.equal(overlaps(a, c), true);
});

test("balance is in minutes: only submitted cards deduct; present and absent count, excused/cancelled/trial don't", () => {
  const card = parseLocal("2026-12-09", "12:00");
  const at = (time: string, minutes: number) => {
    const startsAt = parseLocal("2026-12-08", time);
    return { startsAt, endsAt: new Date(startsAt.getTime() + minutes * 60_000) };
  };
  const b = computeBalance({
    sales: [{ theoryMinutes: 720, drivingClasses: 8 }, { theoryMinutes: 0, drivingClasses: 2 }],
    refunds: [{ theoryMinutes: 0, drivingClasses: 3 }],
    attendances: [
      { status: "PRESENT", lesson: { type: "THEORY", status: "SCHEDULED", cardSubmittedAt: card, ...at("09:00", 120) } },
      { status: "ABSENT", lesson: { type: "THEORY", status: "SCHEDULED", cardSubmittedAt: card, ...at("11:00", 90) } }, // a shorter lesson costs less
      { status: "EXCUSED", lesson: { type: "THEORY", status: "SCHEDULED", cardSubmittedAt: card, ...at("13:00", 120) } },
      { status: "EXPECTED", lesson: { type: "THEORY", status: "CANCELLED", cardSubmittedAt: null, ...at("15:00", 120) } },
      { status: "EXPECTED", lesson: { type: "THEORY", status: "SCHEDULED", cardSubmittedAt: null, ...at("17:00", 180) } }, // ended or upcoming, no card yet
      { status: "EXPECTED", lesson: { type: "DRIVING", status: "SCHEDULED", cardSubmittedAt: null, ...at("20:00", 60) } },
      { status: "PRESENT", lesson: { type: "TRIAL", status: "SCHEDULED", cardSubmittedAt: card, ...at("21:00", 30) } },
    ],
  });
  assert.deepEqual(b.theory, { purchased: 720, refunded: 0, used: 210, scheduled: 180, remaining: 510, available: 330 });
  assert.deepEqual(b.driving, { purchased: 600, refunded: 180, used: 0, scheduled: 60, remaining: 420, available: 360 });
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

// ---------------------------------------------------------------- trials

import { byPriority, canMark, canReschedule, cancelReasonText, isNoShowReason, noShowReasonText, trialState, uncovered } from "./trial-rules";

const trialAt = (date: string, time: string) => ({ status: "SCHEDULED", startsAt: parseLocal(date, time), endsAt: new Date(parseLocal(date, time).getTime() + 30 * 60_000), cardSubmittedAt: null as Date | null, noShowAt: null as Date | null, attendance: null as string | null });

test("the clock does not close a trial: once its time has passed it waits for a person's mark", () => {
  const t = trialAt("2026-12-14", "10:00");
  assert.equal(trialState(t, parseLocal("2026-12-14", "09:59")), "UPCOMING");
  assert.equal(trialState(t, parseLocal("2026-12-14", "10:10")), "NOW");
  assert.equal(trialState(t, parseLocal("2026-12-14", "10:30")), "PENDING");
  // Days later it still waits.
  assert.equal(trialState(t, parseLocal("2026-12-20", "10:30")), "PENDING");
});

test("trial state: cancel beats everything, then the manager's mark", () => {
  const now = parseLocal("2026-12-14", "12:00");
  const t = trialAt("2026-12-14", "10:00");
  assert.equal(trialState({ ...t, noShowAt: now }, now), "NO_SHOW");
  assert.equal(trialState({ ...t, cardSubmittedAt: now, attendance: "PRESENT" }, now), "DONE");
  assert.equal(trialState({ ...t, cardSubmittedAt: now, attendance: "ABSENT" }, now), "NO_SHOW");
  assert.equal(trialState({ ...t, noShowAt: now, cardSubmittedAt: now, attendance: "ABSENT" }, now), "NO_SHOW");
  // …and corrected back.
  assert.equal(trialState({ ...t, noShowAt: null, cardSubmittedAt: now, attendance: "PRESENT" }, now), "DONE");
  assert.equal(trialState({ ...t, status: "CANCELLED", cardSubmittedAt: now, attendance: "PRESENT" }, now), "CANCELLED");
  // Marked while the lesson is still running (the client bought at the desk): held at once.
  const during = parseLocal("2026-12-14", "10:20");
  assert.equal(trialState({ ...t, cardSubmittedAt: during, attendance: "PRESENT" }, during), "DONE");
  // A mark taken back: waiting again.
  assert.equal(trialState({ ...t, cardSubmittedAt: null, noShowAt: null, attendance: "EXPECTED" }, now), "PENDING");
});

test("a trial is rescheduled only when it will not happen or the client did not come; the mark is given once it has started", () => {
  const all = ["UPCOMING", "NOW", "PENDING", "DONE", "NO_SHOW", "CANCELLED"] as const;
  assert.deepEqual(all.filter(canReschedule), ["UPCOMING", "NO_SHOW", "CANCELLED"]);
  assert.deepEqual(all.filter(canMark), ["NOW", "PENDING", "DONE", "NO_SHOW"]);
  assert.equal(noShowReasonText("WARNED"), "предупреждал, запись не отменили");
  assert.equal(noShowReasonText("SILENT"), "не предупредил");
  assert.equal(noShowReasonText(null), "");
  assert.deepEqual([isNoShowReason("WARNED"), isNoShowReason("OTHER"), isNoShowReason(null)], [true, false, false]);
});

test("cancel reason is shown with its note", () => {
  assert.equal(cancelReasonText("TEACHER"), "преподаватель не может");
  assert.equal(cancelReasonText("OTHER: сломался тренажёр: до среды"), "другое — сломался тренажёр: до среды");
  assert.equal(cancelReasonText(null), "");
});

test("a booked trial is uncovered when the roster, the branch or the room no longer fit", () => {
  const start = parseLocal("2026-12-14", "10:00"); // Monday
  const ok = {
    slot: { startsAt: start, endsAt: new Date(start.getTime() + 30 * 60_000) },
    teacherId: "t1",
    roomId: "r1",
    branch: { opensAt: "09:00", closesAt: "21:00", workDays: [1, 2, 3, 4, 5, 6] },
    roster: [{ teacherId: "t1", weekday: 1, startTime: "09:00", endTime: "13:00" }],
    memberIds: ["t1", "t2"],
    trialRoomIds: ["r1"],
  };
  assert.equal(uncovered(ok), null);
  assert.match(uncovered({ ...ok, roster: [{ ...ok.roster[0], startTime: "10:30" }] })!, /по графику/);
  assert.match(uncovered({ ...ok, roster: [] })!, /по графику/);
  assert.match(uncovered({ ...ok, memberIds: ["t2"] })!, /не работает в этом филиале/);
  assert.match(uncovered({ ...ok, branch: { ...ok.branch, workDays: [2, 3] } })!, /филиал/);
  assert.match(uncovered({ ...ok, branch: { ...ok.branch, opensAt: "11:00" } })!, /филиал/);
  assert.match(uncovered({ ...ok, trialRoomIds: [] })!, /аудитория/);
  assert.match(uncovered({ ...ok, teacherId: null })!, /нет преподавателя/);
});

test("free teachers are offered in the branch's order; strangers go last", () => {
  assert.deepEqual(byPriority(["c", "a", "x", "b"], ["a", "b", "c"]), ["a", "b", "c", "x"]);
  assert.deepEqual(byPriority([], ["a"]), []);
});
