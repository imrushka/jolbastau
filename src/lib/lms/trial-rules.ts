/**
 * Pure rules about trial lessons: what state a trial is in, why it was cancelled, and whether
 * the roster still covers it. No database here — the same functions feed the list, the chat
 * patch, the guards and the tests.
 */
import { rosterCovers, withinBranchHours, type BranchHours, type RosterWindow } from "./availability";
import type { Slot } from "./schedule";

export const TRIAL_STAGE = "stage_trial";
/** «Пробный не пройден»: the client did not come. */
export const NO_SHOW_STAGE = "stage_trialdone";
export const DECIDING_STAGE = "stage_deciding";

/** PENDING: the time has passed and nobody has said yet whether the client came. */
export type TrialState = "UPCOMING" | "NOW" | "PENDING" | "DONE" | "NO_SHOW" | "CANCELLED";

export interface TrialFacts {
  status: string;
  startsAt: Date;
  endsAt: Date;
  cardSubmittedAt: Date | null;
  noShowAt: Date | null;
  /** Attendance mark of the client, if any. */
  attendance?: string | null;
}

/**
 * One answer for every screen. A trial has no attendance card, and the clock does not close it
 * either: a person says how it ended — the client came or did not. Until then a trial whose time
 * has passed waits for that mark. Order matters: a cancelled trial is cancelled whatever else is
 * set; then "did not come"; then "held"; only an unmarked trial is placed by the clock.
 */
export function trialState(t: TrialFacts, now: Date): TrialState {
  if (t.status === "CANCELLED") return "CANCELLED";
  if (t.noShowAt) return "NO_SHOW";
  if (t.cardSubmittedAt) return t.attendance === "ABSENT" ? "NO_SHOW" : "DONE";
  if (t.startsAt > now) return "UPCOMING";
  if (t.endsAt > now) return "NOW";
  return "PENDING";
}

/** The mark can be given once the trial has started. */
export const canMark = (s: TrialState) => s === "NOW" || s === "PENDING" || s === "DONE" || s === "NO_SHOW";

/** Why the client was not there. WARNED is a booking the manager should have cancelled in time. */
export const NO_SHOW_REASONS = [
  ["SILENT", "Не предупредил"],
  ["WARNED", "Предупреждал заранее — запись не отменили"],
] as const;
export type NoShowReason = (typeof NO_SHOW_REASONS)[number][0];
export const isNoShowReason = (x: unknown): x is NoShowReason => NO_SHOW_REASONS.some(([c]) => c === x);
const NO_SHOW_SHORT: Record<NoShowReason, string> = { SILENT: "не предупредил", WARNED: "предупреждал, запись не отменили" };
export const noShowReasonText = (r: string | null | undefined): string => (isNoShowReason(r) ? NO_SHOW_SHORT[r] : "");

/** The task that asks the manager for the mark starts with this. */
export const OUTCOME_TASK = "Отметить итог пробного";

export const TRIAL_STATE_LABEL: Record<TrialState, string> = {
  UPCOMING: "Ожидается",
  NOW: "Идёт сейчас",
  PENDING: "Ждёт отметки",
  DONE: "Проведён",
  NO_SHOW: "Не пришёл",
  CANCELLED: "Отменён",
};

export const TRIAL_STATE_TONE: Record<TrialState, "gray" | "green" | "amber" | "red" | "blue" | "violet"> = {
  UPCOMING: "violet",
  NOW: "blue",
  PENDING: "amber",
  DONE: "green",
  NO_SHOW: "red",
  CANCELLED: "gray",
};

/** A trial that can be replaced by a new one: it will not happen, or the client did not come. */
export const canReschedule = (s: TrialState) => s === "UPCOMING" || s === "CANCELLED" || s === "NO_SHOW";
/** Still on the schedule and not started: can be cancelled or given to another teacher. */
export const isAhead = (s: TrialState) => s === "UPCOMING";

export const CANCEL_REASONS = [
  ["TEACHER", "Преподаватель не может"],
  ["CLIENT", "Клиент не может"],
  ["OTHER", "Другое"],
] as const;
export type CancelReason = (typeof CANCEL_REASONS)[number][0] | "DEAL_CLOSED" | "RESCHEDULED";

const REASON_LABEL: Record<string, string> = {
  TEACHER: "преподаватель не может",
  CLIENT: "клиент не может",
  OTHER: "другое",
  DEAL_CLOSED: "сделка закрыта",
  RESCHEDULED: "перенесён",
};

/** Stored as `CODE` or `CODE: free text`. */
export function cancelReasonText(stored: string | null): string {
  if (!stored) return "";
  const [code, ...rest] = stored.split(": ");
  const note = rest.join(": ").trim();
  return [REASON_LABEL[code] ?? code.toLowerCase(), note].filter(Boolean).join(" — ");
}

export interface CoverInput {
  slot: Slot;
  teacherId: string | null;
  roomId: string | null;
  branch: BranchHours;
  /** Roster windows of this branch. */
  roster: RosterWindow[];
  /** Active teachers who work at this branch. */
  memberIds: string[];
  /** Rooms of this branch where trials may be held. */
  trialRoomIds: string[];
}

/** Why a booked trial can no longer be held as planned; null = everything is in place. */
export function uncovered(t: CoverInput): string | null {
  if (!withinBranchHours(t.branch, t.slot)) return "филиал в это время не работает";
  if (!t.teacherId) return "нет преподавателя";
  if (!t.memberIds.includes(t.teacherId)) return "преподаватель не работает в этом филиале";
  if (!rosterCovers(t.roster, t.teacherId, t.slot)) return "преподаватель не работает по графику в это время";
  if (!t.roomId || !t.trialRoomIds.includes(t.roomId)) return "аудитория не для пробных";
  return null;
}

/** Free teachers in the order the branch set: the first one gets the trial. */
export function byPriority(teacherIds: string[], order: string[]): string[] {
  const at = (id: string) => {
    const i = order.indexOf(id);
    return i === -1 ? Number.MAX_SAFE_INTEGER : i;
  };
  return [...teacherIds].sort((a, b) => at(a) - at(b));
}

/** A trial as the deal card, the chat and the list show it. */
export interface TrialInfo {
  id: string;
  startsAt: string;
  endsAt: string;
  state: TrialState;
  branchId: string;
  branchName: string;
  teacherName: string | null;
  roomName: string | null;
  studentId: string | null;
  studentName: string | null;
  /** How many times it was rescheduled before this entry. */
  reschedules: number;
  cancelReason: string;
  /** For a no-show: SILENT, WARNED or null when nobody said. */
  noShowReason: NoShowReason | null;
}
