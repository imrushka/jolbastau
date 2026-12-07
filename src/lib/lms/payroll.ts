import { prisma } from "@/lib/prisma";
import { addDays, parseLocal, todayLocal } from "./time";

/** A calendar month in Almaty time, [from, to). `month` = "YYYY-MM", default: current. */
export function monthRange(month?: string, now = new Date()): { from: Date; to: Date; label: string; key: string; prev: string; next: string } {
  const key = month && /^\d{4}-\d{2}$/.test(month) ? month : todayLocal(now).slice(0, 7);
  const first = `${key}-01`;
  const nextFirst = `${addDays(`${key}-28`, 4).slice(0, 7)}-01`;
  const prevKey = addDays(first, -1).slice(0, 7);
  const label = new Intl.DateTimeFormat("ru-RU", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${first}T12:00:00Z`));
  return { from: parseLocal(first, "00:00"), to: parseLocal(nextFirst, "00:00"), label, key, prev: prevKey, next: nextFirst.slice(0, 7) };
}

export interface Workload {
  minutes: number;
  lessons: number;
  /** Tenge, from each lesson's snapshotted minutes × rate. */
  pay: number;
}

/**
 * Conducted = the lesson ended, a teacher was assigned, and the attendance card was
 * submitted. Pay uses the minutes and rate frozen on the lesson at submission.
 */
export async function workload(from: Date, to: Date, teacherIds?: string[]): Promise<Map<string, Workload>> {
  const lessons = await prisma.lesson.findMany({
    where: {
      status: "SCHEDULED",
      cardSubmittedAt: { not: null },
      teacherId: teacherIds ? { in: teacherIds } : { not: null },
      startsAt: { gte: from, lt: to },
    },
    select: { teacherId: true, paidMinutes: true, paidRate: true },
  });
  const acc = new Map<string, { minutes: number; lessons: number; money60: number }>();
  for (const l of lessons) {
    const a = acc.get(l.teacherId!) ?? { minutes: 0, lessons: 0, money60: 0 };
    a.minutes += l.paidMinutes ?? 0;
    a.lessons += 1;
    a.money60 += (l.paidMinutes ?? 0) * (l.paidRate ?? 0); // keep exact; divide once
    acc.set(l.teacherId!, a);
  }
  return new Map([...acc].map(([id, a]) => [id, { minutes: a.minutes, lessons: a.lessons, pay: Math.round(a.money60 / 60) }]));
}

export const hours = (minutes: number) => (minutes / 60).toLocaleString("ru-RU", { maximumFractionDigits: 2 });
