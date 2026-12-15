"use server";

import { unstable_rethrow } from "next/navigation";
import { refresh } from "next/cache";
import { prisma } from "@/lib/prisma";
import { emit } from "@/lib/crm/bus";
import { AccessError, branchFilter, requireRole, type Viewer } from "@/lib/lms/access";
import { trialHeatmap, weekDays } from "@/lib/lms/availability";
import { trialAvailability, trialRoster } from "@/lib/lms/booking";
import { UserError } from "@/lib/lms/errors";
import { TRIAL_MINUTES } from "@/lib/lms/schedule";
import { CANCEL_REASONS, isNoShowReason, type NoShowReason } from "@/lib/lms/trial-rules";
import { bookTrialFor, cancelTrial, handOverTrials, rescheduleTrial, setTrialOutcome, setTrialTeacher, undoTrial, type TrialOutcome, type TrialUndo } from "@/lib/lms/trials";
import { addDays, localParts, minutesToTime, parseLocal, SLOT_MIN, startOfWeek, timeToMinutes, todayLocal, WEEKDAY_SHORT } from "@/lib/lms/time";

export interface ActionResult {
  error?: string;
  /** What happened, for the toast. */
  text?: string;
  /** Present when the step can be taken back. */
  undo?: TrialUndo;
  lessonId?: string;
  /** After a trial's mark: what it was before, to take the step back. */
  prev?: { outcome: TrialOutcome | null; reason: NoShowReason | null };
}

async function run(fn: (viewer: Viewer) => Promise<ActionResult & { leadIds?: string[] }>): Promise<ActionResult> {
  try {
    const viewer = await requireRole("ADMIN", "BRANCH_MANAGER", "SALES");
    const { leadIds, ...out } = await fn(viewer);
    for (const leadId of leadIds ?? []) emit({ kind: "lead", leadId });
    refresh();
    return out;
  } catch (e) {
    unstable_rethrow(e);
    if (e instanceof UserError || e instanceof AccessError) return { error: e.message };
    console.error(e);
    return { error: "Что-то пошло не так. Попробуйте ещё раз." };
  }
}

/** A branch manager works only with their own branch. */
function assertBranchScope(viewer: Viewer, branchId: string) {
  const scope = branchFilter(viewer);
  if (scope.branchId && scope.branchId !== branchId) throw new UserError("Это не ваш филиал");
}

async function trialBranch(viewer: Viewer, lessonId: string) {
  const l = await prisma.lesson.findUnique({ where: { id: lessonId }, select: { branchId: true, type: true } });
  if (!l || l.type !== "TRIAL") throw new UserError("Пробный не найден");
  assertBranchScope(viewer, l.branchId);
  return l.branchId;
}

const slotStart = (date: string, time: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) throw new UserError("Выберите время пробного");
  return parseLocal(date, time);
};

export interface TrialWeek {
  branches: { id: string; name: string }[];
  branchId: string;
  monday: string;
  today: string;
  days: { date: string; label: string; closed: boolean }[];
  /** Start times of the rows, minutes from midnight. */
  rows: number[];
  /** `YYYY-MM-DDTHH:mm` → how many more trials fit, who would hold them (priority order), where. */
  cells: Record<string, { count: number; teachers: { id: string; name: string }[]; room: string }>;
  /** Why the grid is empty, if it is. */
  notice: string | null;
}

/** One week of trial availability for a branch — the number tiles of the heatmap. */
export async function trialWeek(input: { branchId?: string | null; date?: string | null }): Promise<TrialWeek | { error: string }> {
  try {
    const viewer = await requireRole("ADMIN", "BRANCH_MANAGER", "SALES");
    const scope = branchFilter(viewer);
    const branches = await prisma.branch.findMany({ where: { online: false, autodrom: false, ...(scope.branchId ? { id: scope.branchId } : {}) }, orderBy: { name: "asc" } });
    const branch = branches.find((b) => b.id === input.branchId) ?? branches[0];
    if (!branch) return { error: "Сначала создайте филиал с аудиториями" };
    const now = new Date();
    const today = todayLocal(now);
    const monday = startOfWeek(input.date && /^\d{4}-\d{2}-\d{2}$/.test(input.date) ? input.date : today);
    const days = weekDays(monday);
    const [roster, rooms] = await Promise.all([
      trialRoster(branch.id),
      prisma.room.findMany({ where: { branchId: branch.id, trialPriority: { not: null } }, orderBy: { trialPriority: "asc" }, select: { id: true, name: true, trialPriority: true } }),
    ]);
    const busy = await prisma.lesson.findMany({
      where: {
        status: "SCHEDULED",
        startsAt: { lt: parseLocal(addDays(monday, 7), "00:00") },
        endsAt: { gt: parseLocal(monday, "00:00") },
        OR: [{ roomId: { in: rooms.map((r) => r.id) } }, { teacherId: { in: roster.order } }],
      },
      select: { teacherId: true, roomId: true, startsAt: true, endsAt: true },
    });
    const heat = trialHeatmap({ days, branch, roster: roster.windows, rooms: rooms.map((r) => ({ id: r.id, trialPriority: r.trialPriority! })), busy, now });
    const roomName = new Map(rooms.map((r) => [r.id, r.name]));
    const at = (id: string) => roster.order.indexOf(id);
    const cells: TrialWeek["cells"] = {};
    for (const [day, row] of heat) {
      for (const [m, cell] of row) {
        cells[`${day}T${minutesToTime(m)}`] = {
          count: cell.count,
          teachers: [...cell.teacherIds].sort((a, b) => at(a) - at(b)).map((id) => ({ id, name: roster.names.get(id) ?? "—" })),
          room: roomName.get(cell.roomIds[0]) ?? "—",
        };
      }
    }
    // Opened without a date at the end of a week with nothing left to book: show the next one.
    if (!input.date && Object.keys(cells).length === 0 && rooms.length && roster.windows.length) return trialWeek({ branchId: branch.id, date: addDays(monday, 7) });
    const rows: number[] = [];
    for (let m = timeToMinutes(branch.opensAt); m + TRIAL_MINUTES <= timeToMinutes(branch.closesAt); m += SLOT_MIN) rows.push(m);
    return {
      branches: branches.map((b) => ({ id: b.id, name: b.name })),
      branchId: branch.id,
      monday,
      today,
      days: days.map((d) => {
        const wd = localParts(parseLocal(d, "12:00")).weekday;
        return { date: d, label: `${WEEKDAY_SHORT[wd - 1]} ${Number(d.slice(8))}.${d.slice(5, 7)}`, closed: !branch.workDays.includes(wd) };
      }),
      rows,
      cells,
      notice: rooms.length === 0 ? "В филиале нет аудиторий для пробных — добавьте их в настройках филиала." : roster.windows.length === 0 ? "Ни у одного преподавателя нет графика в этом филиале — задайте его на вкладке «График»." : null,
    };
  } catch (e) {
    unstable_rethrow(e);
    if (e instanceof UserError || e instanceof AccessError) return { error: e.message };
    console.error(e);
    return { error: "Не получилось загрузить расписание пробных" };
  }
}

export async function bookTrialAction(input: {
  branchId: string; date: string; time: string; teacherId?: string | null; notes?: string | null;
  leadId?: string | null; other?: { name: string; phone?: string | null } | null;
  studentId?: string | null; newStudent?: { name: string; phone?: string | null } | null;
}): Promise<ActionResult> {
  return run(async (viewer) => {
    assertBranchScope(viewer, String(input.branchId));
    const r = await bookTrialFor({
      branchId: String(input.branchId), startsAt: slotStart(input.date, input.time), teacherId: input.teacherId || null, notes: input.notes?.trim() || null,
      authorId: viewer.id, leadId: input.leadId || null, other: input.other?.name ? input.other : null,
      studentId: input.studentId || null, newStudent: input.newStudent?.name ? input.newStudent : null,
    });
    return r;
  });
}

export async function rescheduleTrialAction(input: { fromId: string; branchId: string; date: string; time: string; teacherId?: string | null }): Promise<ActionResult> {
  return run(async (viewer) => {
    await trialBranch(viewer, String(input.fromId));
    assertBranchScope(viewer, String(input.branchId));
    return rescheduleTrial({ fromId: String(input.fromId), branchId: String(input.branchId), startsAt: slotStart(input.date, input.time), teacherId: input.teacherId || null, authorId: viewer.id });
  });
}

export async function cancelTrialAction(input: { lessonId: string; reason: string; note?: string | null }): Promise<ActionResult> {
  return run(async (viewer) => {
    await trialBranch(viewer, String(input.lessonId));
    const code = CANCEL_REASONS.find(([c]) => c === input.reason)?.[0];
    if (!code) throw new UserError("Выберите причину отмены");
    const note = String(input.note ?? "").trim().slice(0, 200);
    if (code === "OTHER" && !note) throw new UserError("Напишите, почему пробный отменяется");
    return cancelTrial(String(input.lessonId), note ? `${code}: ${note}` : code, viewer.id);
  });
}

/**
 * «Был на пробном» / «Не пришёл»: the manager's word on a trial that has started. Nothing else closes a trial.
 * `outcome: null` takes the mark back (the undo of the toast).
 */
export async function setTrialOutcomeAction(input: { lessonId: string; outcome: TrialOutcome | null; reason?: NoShowReason | null }): Promise<ActionResult> {
  return run(async (viewer) => {
    await trialBranch(viewer, String(input.lessonId));
    const outcome = input.outcome === "HELD" || input.outcome === "NO_SHOW" ? input.outcome : null;
    const { leadIds, text, prev } = await setTrialOutcome(String(input.lessonId), outcome, isNoShowReason(input.reason) ? input.reason : null, viewer.id);
    return { leadIds, text, prev };
  });
}

export async function undoTrialAction(undo: TrialUndo): Promise<ActionResult> {
  return run(async (viewer) => {
    if (!undo || typeof undo.lessonId !== "string" || !["book", "reschedule", "cancel"].includes(undo.kind)) throw new UserError("Отменить уже нельзя");
    return undoTrial(undo, viewer.id);
  });
}

/** Free teachers for an upcoming trial, best priority first — for «Сменить преподавателя». */
export async function trialTeachers(lessonId: string): Promise<{ id: string; name: string }[]> {
  const viewer = await requireRole("ADMIN", "BRANCH_MANAGER", "SALES");
  const l = await prisma.lesson.findUnique({ where: { id: String(lessonId) } });
  if (!l || l.type !== "TRIAL") return [];
  const scope = branchFilter(viewer);
  if (scope.branchId && scope.branchId !== l.branchId) return [];
  const avail = await trialAvailability(l.branchId, l);
  const names = await prisma.teacher.findMany({ where: { id: { in: avail.teacherIds } }, select: { id: true, name: true } });
  return avail.teacherIds.map((id) => ({ id, name: names.find((n) => n.id === id)?.name ?? "—" }));
}

export async function setTrialTeacherAction(input: { lessonId: string; teacherId: string }): Promise<ActionResult> {
  return run(async (viewer) => {
    await trialBranch(viewer, String(input.lessonId));
    const r = await setTrialTeacher(String(input.lessonId), String(input.teacherId), viewer.id);
    return { text: r.text, leadIds: r.leadId ? [r.leadId] : [] };
  });
}

/** Hands all upcoming trials of a teacher at a branch to free colleagues (before taking them off the roster). */
export async function handOverAction(input: { teacherId: string; branchId: string }): Promise<ActionResult> {
  return run(async (viewer) => {
    if (viewer.role === "SALES") throw new UserError("График меняет администратор или менеджер филиала");
    assertBranchScope(viewer, String(input.branchId));
    const r = await handOverTrials(String(input.teacherId), String(input.branchId), viewer.id);
    if (r.moved === 0 && r.left.length === 0) return { text: "У преподавателя нет пробных впереди" };
    return { text: `Передано другим преподавателям: ${r.moved}${r.left.length ? `. Некому передать (${r.left.length}): ${r.left.slice(0, 3).join("; ")} — перенесите или отмените их` : ""}` };
  });
}
