import { prisma } from "@/lib/prisma";
import { addDays, parseLocal, todayLocal } from "./time";

/** First day of this month and of next month (Almaty), as Dates. */
export function monthRange(now = new Date()): { from: Date; to: Date; label: string } {
  const today = todayLocal(now);
  const first = `${today.slice(0, 8)}01`;
  const nextFirst = `${addDays(`${today.slice(0, 8)}28`, 4).slice(0, 8)}01`;
  const label = new Intl.DateTimeFormat("ru-RU", { month: "long", year: "numeric", timeZone: "Asia/Almaty" }).format(now);
  return { from: parseLocal(first, "00:00"), to: parseLocal(nextFirst, "00:00"), label };
}

/**
 * Minutes taught per teacher in [from, min(to, now)): held (not cancelled) lessons that
 * have already ended.
 */
export async function minutesTaught(from: Date, to: Date, teacherIds?: string[]): Promise<Map<string, number>> {
  const end = new Date(Math.min(to.getTime(), Date.now()));
  const lessons = await prisma.lesson.findMany({
    where: { status: "SCHEDULED", startsAt: { gte: from }, endsAt: { lte: end }, ...(teacherIds ? { teacherId: { in: teacherIds } } : {}) },
    select: { teacherId: true, startsAt: true, endsAt: true },
  });
  const out = new Map<string, number>();
  for (const l of lessons) {
    out.set(l.teacherId, (out.get(l.teacherId) ?? 0) + (l.endsAt.getTime() - l.startsAt.getTime()) / 60_000);
  }
  return out;
}

export function pay(minutes: number, hourlyRate: number): number {
  return Math.round((minutes / 60) * hourlyRate);
}
