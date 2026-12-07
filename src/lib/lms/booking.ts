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
import { UserError } from "./errors";
import { conflictMessage, findConflicts, type Db } from "./queries";
import { TRIAL_MINUTES, type Slot } from "./schedule";
import { fmtRange, isAligned, localParts, SLOT_MIN } from "./time";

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
  /** null/undefined = pick any free rostered teacher. */
  teacherId?: string | null;
  studentId?: string | null;
  newStudent?: { name: string; phone?: string | null };
  notes?: string | null;
}

export interface TrialAvailability {
  teacherIds: string[];
  roomIds: string[];
}

/** Who can take a trial at this exact time, and which rooms are free (priority order). */
export async function trialAvailability(branchId: string, slot: Slot, db: Db = prisma): Promise<TrialAvailability> {
  const weekday = localParts(slot.startsAt).weekday;
  const [roster, rooms] = await Promise.all([
    db.teacherAvailability.findMany({ where: { branchId, weekday, teacher: { active: true } } }),
    db.room.findMany({ where: { branchId, trialPriority: { not: null } }, select: { id: true, trialPriority: true } }),
  ]);
  const teacherIds = [...new Set(roster.map((r) => r.teacherId))];
  const busy = await db.lesson.findMany({
    where: {
      status: "SCHEDULED",
      startsAt: { lt: slot.endsAt },
      endsAt: { gt: slot.startsAt },
      OR: [{ roomId: { in: rooms.map((r) => r.id) } }, { teacherId: { in: teacherIds } }],
    },
    select: { teacherId: true, roomId: true, startsAt: true, endsAt: true },
  });
  return {
    teacherIds: freeRosterTeachers(roster, busy, slot),
    roomIds: freeTrialRooms(rooms.map((r) => ({ id: r.id, trialPriority: r.trialPriority! })), busy, slot),
  };
}

/** Books a 30-minute trial; usable from forms and (later) the AmoCRM webhook. */
export async function bookTrial(o: TrialOptions) {
  const slot = { startsAt: o.startsAt, endsAt: new Date(o.startsAt.getTime() + TRIAL_MINUTES * 60_000) };
  if (slot.startsAt < new Date()) throw new UserError("Нельзя записать на прошедшее время");

  return scheduleTx(async (tx) => {
    await assertBookable({ branchId: o.branchId, slots: [slot], studentIds: o.studentId ? [o.studentId] : [] }, tx);
    const avail = await trialAvailability(o.branchId, slot, tx);
    if (avail.roomIds.length === 0) throw new UserError("Нет свободной аудитории для пробного в это время");
    if (avail.teacherIds.length === 0) throw new UserError("Нет свободного преподавателя по графику в это время");

    let teacherId = o.teacherId ?? null;
    if (teacherId && !avail.teacherIds.includes(teacherId)) {
      throw new UserError("Этот преподаватель не работает по графику в это время или уже занят");
    }
    if (!teacherId) {
      // Spread trials: pick the free teacher with the fewest lessons that day.
      const dayStart = new Date(slot.startsAt.getTime() - localParts(slot.startsAt).minutes * 60_000);
      const dayEnd = new Date(dayStart.getTime() + 24 * 3600_000);
      const loads = await tx.lesson.groupBy({
        by: ["teacherId"],
        where: { teacherId: { in: avail.teacherIds }, status: "SCHEDULED", startsAt: { gte: dayStart, lt: dayEnd } },
        _count: true,
      });
      const load = new Map(loads.map((l) => [l.teacherId, l._count]));
      teacherId = [...avail.teacherIds].sort((a, b) => (load.get(a) ?? 0) - (load.get(b) ?? 0))[0];
    }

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
        attendances: { create: { studentId } },
      },
    });
  });
}
