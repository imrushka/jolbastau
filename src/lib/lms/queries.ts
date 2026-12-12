import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma/client";
import { computeBalance, type Balance } from "./balance";
import { overlaps, type Slot } from "./schedule";
import { fmtRange } from "./time";

export type Db = typeof prisma | Prisma.TransactionClient;

const balanceInclude = {
  // A cancelled order gives nothing.
  sales: { where: { cancelledAt: null }, select: { theoryMinutes: true, drivingClasses: true } },
  refunds: { select: { theoryMinutes: true, drivingClasses: true } },
  attendances: { select: { status: true, lesson: { select: { type: true, status: true, cardSubmittedAt: true, startsAt: true, endsAt: true } } } },
} as const;

export async function getBalance(studentId: string, db: Db = prisma): Promise<Balance> {
  const s = await db.student.findUniqueOrThrow({ where: { id: studentId }, select: balanceInclude });
  return computeBalance(s);
}

export async function getBalances(studentIds: string[]): Promise<Map<string, Balance>> {
  if (studentIds.length === 0) return new Map();
  const rows = await prisma.student.findMany({ where: { id: { in: studentIds } }, select: { id: true, ...balanceInclude } });
  return new Map(rows.map((r) => [r.id, computeBalance(r)]));
}

export interface ConflictQuery {
  slots: Slot[];
  teacherId?: string | null;
  roomId?: string | null;
  studentIds?: string[];
  /** Lessons being edited — never conflict with themselves. */
  excludeLessonIds?: string[];
}

/** For every slot, in order: who is already busy then (teacher, room or a student). Empty = free. */
export async function conflictsBySlot(q: ConflictQuery, db: Db = prisma): Promise<string[][]> {
  if (q.slots.length === 0) return [];
  const from = new Date(Math.min(...q.slots.map((s) => s.startsAt.getTime())));
  const to = new Date(Math.max(...q.slots.map((s) => s.endsAt.getTime())));

  const who = [
    q.teacherId ? { teacherId: q.teacherId } : null,
    q.roomId ? { roomId: q.roomId } : null,
    q.studentIds?.length ? { attendances: { some: { studentId: { in: q.studentIds } } } } : null,
  ].filter((x): x is NonNullable<typeof x> => x !== null);
  if (who.length === 0) return q.slots.map(() => []);

  const existing = await db.lesson.findMany({
    where: {
      status: "SCHEDULED",
      startsAt: { lt: to },
      endsAt: { gt: from },
      id: q.excludeLessonIds?.length ? { notIn: q.excludeLessonIds } : undefined,
      OR: who,
    },
    select: {
      startsAt: true,
      endsAt: true,
      teacherId: true,
      roomId: true,
      teacher: { select: { name: true } },
      room: { select: { name: true } },
      attendances: { select: { studentId: true, student: { select: { name: true } } } },
    },
    orderBy: { startsAt: "asc" },
  });

  return q.slots.map((s) => {
    const out: string[] = [];
    for (const l of existing) {
      if (!overlaps(s, l)) continue;
      const when = fmtRange(l.startsAt, l.endsAt);
      if (q.teacherId && l.teacherId === q.teacherId) out.push(`Преподаватель ${l.teacher?.name} занят: ${when}`);
      else if (q.roomId && l.roomId === q.roomId) out.push(`Аудитория «${l.room?.name}» занята: ${when}`);
      else {
        const st = l.attendances.find((a) => q.studentIds?.includes(a.studentId));
        if (st) out.push(`Студент ${st.student.name} уже записан: ${when}`);
      }
    }
    return out;
  });
}

/** Human-readable list of double bookings for a teacher, room or student. */
export async function findConflicts(q: ConflictQuery, db: Db = prisma): Promise<string[]> {
  return [...new Set((await conflictsBySlot(q, db)).flat())];
}

export function conflictMessage(conflicts: string[]): string {
  const head = conflicts.slice(0, 3).join("; ");
  return conflicts.length > 3 ? `${head} и ещё ${conflicts.length - 3}` : head;
}
