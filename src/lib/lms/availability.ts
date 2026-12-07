/**
 * Pure availability rules shared by every booking path (forms today, AmoCRM later)
 * and by the trial heatmap. Everything is computed from the actual lessons, rooms and
 * roster — the schedule grid only draws the result.
 */
import { overlaps, TRIAL_MINUTES, type Slot } from "./schedule";
import { addDays, localParts, parseLocal, SLOT_MIN, timeToMinutes } from "./time";

export interface BusyLesson {
  teacherId: string | null;
  roomId: string | null;
  startsAt: Date;
  endsAt: Date;
}

export interface RosterWindow {
  teacherId: string;
  weekday: number;
  startTime: string;
  endTime: string;
}

export interface TrialRoom {
  id: string;
  trialPriority: number;
}

export interface BranchHours {
  opensAt: string;
  closesAt: string;
  workDays: number[];
}

/** Slot lies on one working day of the branch, inside its opening hours. */
export function withinBranchHours(branch: BranchHours, slot: Slot): boolean {
  const s = localParts(slot.startsAt);
  const e = localParts(new Date(slot.endsAt.getTime() - 1));
  if (s.date !== e.date || !branch.workDays.includes(s.weekday)) return false;
  const endMin = s.minutes + (slot.endsAt.getTime() - slot.startsAt.getTime()) / 60_000;
  return s.minutes >= timeToMinutes(branch.opensAt) && endMin <= timeToMinutes(branch.closesAt);
}

/** The teacher's roster has one window covering the whole slot on that weekday. */
export function rosterCovers(roster: RosterWindow[], teacherId: string, slot: Slot): boolean {
  const s = localParts(slot.startsAt);
  const endMin = s.minutes + (slot.endsAt.getTime() - slot.startsAt.getTime()) / 60_000;
  return roster.some(
    (w) => w.teacherId === teacherId && w.weekday === s.weekday && timeToMinutes(w.startTime) <= s.minutes && timeToMinutes(w.endTime) >= endMin,
  );
}

export function teacherFree(busy: BusyLesson[], teacherId: string, slot: Slot): boolean {
  return !busy.some((b) => b.teacherId === teacherId && overlaps(b, slot));
}

export function roomFree(busy: BusyLesson[], roomId: string, slot: Slot): boolean {
  return !busy.some((b) => b.roomId === roomId && overlaps(b, slot));
}

/** Teachers on the roster for this slot who have nothing else booked. */
export function freeRosterTeachers(roster: RosterWindow[], busy: BusyLesson[], slot: Slot): string[] {
  const ids = [...new Set(roster.map((w) => w.teacherId))];
  return ids.filter((t) => rosterCovers(roster, t, slot) && teacherFree(busy, t, slot));
}

/** Free trial rooms for the slot, best priority first. */
export function freeTrialRooms(rooms: TrialRoom[], busy: BusyLesson[], slot: Slot): string[] {
  return [...rooms].sort((a, b) => a.trialPriority - b.trialPriority).filter((r) => roomFree(busy, r.id, slot)).map((r) => r.id);
}

export interface HeatCell {
  /** How many trials can still be booked in this slot: min(free teachers, free rooms). */
  count: number;
  teacherIds: string[];
  roomIds: string[];
}

/**
 * Trial heatmap: for each day and each 30-minute start time, how many more trials fit.
 * Cells that can't take a trial (past, closed, no teacher, no room) are left out.
 */
export function trialHeatmap(input: {
  days: string[];
  branch: BranchHours;
  roster: RosterWindow[];
  rooms: TrialRoom[];
  busy: BusyLesson[];
  now: Date;
}): Map<string, Map<number, HeatCell>> {
  const out = new Map<string, Map<number, HeatCell>>();
  const open = timeToMinutes(input.branch.opensAt);
  const close = timeToMinutes(input.branch.closesAt);
  for (const day of input.days) {
    const row = new Map<number, HeatCell>();
    for (let m = open; m + TRIAL_MINUTES <= close; m += SLOT_MIN) {
      const startsAt = new Date(parseLocal(day, "00:00").getTime() + m * 60_000);
      const slot = { startsAt, endsAt: new Date(startsAt.getTime() + TRIAL_MINUTES * 60_000) };
      if (startsAt < input.now || !withinBranchHours(input.branch, slot)) continue;
      const teacherIds = freeRosterTeachers(input.roster, input.busy, slot);
      const roomIds = freeTrialRooms(input.rooms, input.busy, slot);
      const count = Math.min(teacherIds.length, roomIds.length);
      if (count > 0) row.set(m, { count, teacherIds, roomIds });
    }
    out.set(day, row);
  }
  return out;
}

export function weekDays(monday: string): string[] {
  return Array.from({ length: 7 }, (_, i) => addDays(monday, i));
}
