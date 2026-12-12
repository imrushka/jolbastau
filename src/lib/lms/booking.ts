/**
 * The single gatekeeper for putting anything on the schedule. Every path that creates or
 * moves a lesson — dashboard forms today, the AmoCRM integration later — goes through
 * here, so the same rules always apply:
 *   • times sit on the 30-minute grid, inside the branch's working days and hours;
 *   • the room, the teacher and every student are free (across all branches);
 *   • trials also need a rostered teacher and a trial room (picked by branch priority).
 * Mutations run under one Postgres advisory lock so two bookings can't race into the
 * same slot.
 */
import { prisma } from "@/lib/prisma";
import { freeRosterTeachers, freeTrialRooms, withinBranchHours } from "./availability";
import { byPriority } from "./trial-rules";
import { UserError } from "./errors";
import { conflictMessage, findConflicts, type Db } from "./queries";
import { TRIAL_MINUTES, type Slot } from "./schedule";
import { fmtRange, isAligned, SLOT_MIN } from "./time";

const SCHEDULE_LOCK = 724_001;

/** Run schedule mutations one at a time (transaction-scoped advisory lock). */
export function scheduleTx<T>(fn: (tx: Db) => Promise<T>): Promise<T> {
  return prisma.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${SCHEDULE_LOCK})`;
      return fn(tx);
    },
    { timeout: 20_000 },
  );
}

export interface BookableQuery {
  branchId: string;
  slots: Slot[];
  teacherId?: string | null;
  roomId?: string | null;
  studentIds?: string[];
  excludeLessonIds?: string[];
}

/** Throws a UserError describing the first problem, or returns quietly. */
export async function assertBookable(q: BookableQuery, db: Db = prisma): Promise<void> {
  const branch = await db.branch.findUniqueOrThrow({ where: { id: q.branchId } });
  for (const s of q.slots) {
    const minutes = (s.endsAt.getTime() - s.startsAt.getTime()) / 60_000;
    if (!isAligned(s.startsAt) || minutes <= 0 || minutes % SLOT_MIN !== 0) {
      throw new UserError(`Время должно быть кратно ${SLOT_MIN} минутам (начало в :00 или :30): ${fmtRange(s.startsAt, s.endsAt)}`);
    }
    if (!withinBranchHours(branch, s)) {
      throw new UserError(`Вне рабочего времени филиала «${branch.name}» (${branch.opensAt}–${branch.closesAt}): ${fmtRange(s.startsAt, s.endsAt)}`);
    }
  }
  if (q.roomId) {
    const room = await db.room.findUnique({ where: { id: q.roomId } });
    if (!room || room.branchId !== q.branchId) throw new UserError("Аудитория из другого филиала");
  }
  const conflicts = await findConflicts(
    { slots: q.slots, teacherId: q.teacherId, roomId: q.roomId, studentIds: q.studentIds, excludeLessonIds: q.excludeLessonIds },
    db,
  );
  if (conflicts.length) throw new UserError(`Пересечения: ${conflictMessage(conflicts)}`);
}

export interface TrialOptions {
  branchId: string;
  startsAt: Date;
  /** null/undefined = the first free teacher in the branch's priority order. */
  teacherId?: string | null;
  studentId?: string | null;
  newStudent?: { name: string; phone?: string | null };
  notes?: string | null;
  /** The deal this trial belongs to. */
  leadId?: string | null;
  /** The earlier trial this one replaces. */
  rescheduledFromId?: string | null;
  createdById?: string | null;
}

export interface TrialAvailability {
  /** Free teachers, best priority first. */
  teacherIds: string[];
  /** Free trial rooms, best priority first. */
  roomIds: string[];
}

/**
 * Who can hold trials at a branch: active teachers who work there, in priority order, with
 * their weekly windows. The heatmap, the booking and the guards all start from this.
 */
export async function trialRoster(branchId: string, db: Db = prisma) {
  const members = await db.teacherBranch.findMany({
    where: { branchId, teacher: { active: true } },
    orderBy: [{ priority: "asc" }, { createdAt: "asc" }],
    select: { teacherId: true, priority: true, teacher: { select: { name: true } } },
  });
  const order = members.map((m) => m.teacherId);
  const windows = order.length ? await db.teacherAvailability.findMany({ where: { branchId, teacherId: { in: order } } }) : [];
  return { order, windows, names: new Map(members.map((m) => [m.teacherId, m.teacher.name])) };
}

/** Who can take a trial at this exact time, and which rooms are free — both in priority order. */
export async function trialAvailability(branchId: string, slot: Slot, db: Db = prisma): Promise<TrialAvailability> {
  const [{ order, windows }, rooms] = await Promise.all([
    trialRoster(branchId, db),
    db.room.findMany({ where: { branchId, trialPriority: { not: null } }, select: { id: true, trialPriority: true } }),
  ]);
  const busy = await db.lesson.findMany({
    where: {
      status: "SCHEDULED",
      startsAt: { lt: slot.endsAt },
      endsAt: { gt: slot.startsAt },
      OR: [{ roomId: { in: rooms.map((r) => r.id) } }, { teacherId: { in: order } }],
    },
    select: { teacherId: true, roomId: true, startsAt: true, endsAt: true },
  });
  return {
    teacherIds: byPriority(freeRosterTeachers(windows, busy, slot), order),
    roomIds: freeTrialRooms(rooms.map((r) => ({ id: r.id, trialPriority: r.trialPriority! })), busy, slot),
  };
}

/** Books a 30-minute trial inside a schedule transaction (see scheduleTx). */
export async function bookTrialTx(tx: Db, o: TrialOptions) {
  const slot = { startsAt: o.startsAt, endsAt: new Date(o.startsAt.getTime() + TRIAL_MINUTES * 60_000) };
  if (slot.startsAt < new Date()) throw new UserError("Нельзя записать на прошедшее время");

  await assertBookable({ branchId: o.branchId, slots: [slot], studentIds: o.studentId ? [o.studentId] : [] }, tx);
  const avail = await trialAvailability(o.branchId, slot, tx);
  if (avail.roomIds.length === 0) throw new UserError("Нет свободной аудитории для пробного в это время");
  if (avail.teacherIds.length === 0) throw new UserError("Нет свободного преподавателя по графику в это время");

  if (o.teacherId && !avail.teacherIds.includes(o.teacherId)) {
    throw new UserError("Этот преподаватель не работает по графику в это время или уже занят");
  }
  const teacherId = o.teacherId ?? avail.teacherIds[0];

  let studentId = o.studentId ?? null;
  if (!studentId) {
    if (!o.newStudent?.name) throw new UserError("Выберите студента или введите имя нового");
    studentId = (await tx.student.create({ data: { name: o.newStudent.name, phone: o.newStudent.phone ?? null } })).id;
  }

  return tx.lesson.create({
    data: {
      type: "TRIAL",
      ...slot,
      branchId: o.branchId,
      roomId: avail.roomIds[0],
      teacherId,
      notes: o.notes ?? null,
      leadId: o.leadId ?? null,
      rescheduledFromId: o.rescheduledFromId ?? null,
      createdById: o.createdById ?? null,
      attendances: { create: { studentId } },
    },
  });
}

/** Books a 30-minute trial; usable from forms and (later) outside integrations. */
export function bookTrial(o: TrialOptions) {
  return scheduleTx((tx) => bookTrialTx(tx, o));
}
