/**
 * Database side of a group's course. The course is a number of minutes (Group.totalMinutes);
 * its lessons are the only record of how those minutes are placed, so after any change to the
 * lessons call syncGroup() — it renumbers them and refreshes the group's summary columns.
 */
import type { Db } from "./queries";
import { courseHours } from "./schedule";
import { localParts, minutesBetween } from "./time";

/** Lessons in time order get №1…n; cancelled ones lose their number. Also refreshes the summary. */
export async function syncGroup(db: Db, groupId: string): Promise<void> {
  const lessons = await db.lesson.findMany({
    where: { groupId },
    select: { id: true, number: true, status: true, startsAt: true, endsAt: true },
    orderBy: [{ startsAt: "asc" }, { createdAt: "asc" }],
  });
  let n = 0;
  for (const l of lessons) {
    const number = l.status === "SCHEDULED" ? ++n : null;
    if (l.number !== number) await db.lesson.update({ where: { id: l.id }, data: { number } });
  }
  const live = lessons.filter((l) => l.status === "SCHEDULED");
  if (live.length === 0) return;
  await db.group.update({
    where: { id: groupId },
    data: {
      firstLessonAt: live[0].startsAt,
      durationMin: minutesBetween(live[0].startsAt, live[0].endsAt),
      weekdays: [...new Set(live.map((l) => localParts(l.startsAt).weekday))].sort(),
      lessonCount: live.length,
    },
  });
}

/** Minutes of the curriculum that are not on the schedule (optionally ignoring some lessons). */
export async function unplacedMinutes(db: Db, groupId: string, excludeLessonIds: string[] = []): Promise<number> {
  const g = await db.group.findUniqueOrThrow({
    where: { id: groupId },
    select: { totalMinutes: true, lessons: { where: { id: { notIn: excludeLessonIds } }, select: { startsAt: true, endsAt: true, status: true, cardSubmittedAt: true } } },
  });
  return courseHours(g.totalMinutes, g.lessons).unplaced;
}

/** Audit trail: who changed the schedule and how. */
export async function logChange(db: Db, c: { branchId: string; lessonId?: string | null; groupId?: string | null; authorId?: string | null; summary: string }): Promise<void> {
  await db.scheduleChange.create({ data: { branchId: c.branchId, lessonId: c.lessonId ?? null, groupId: c.groupId ?? null, authorId: c.authorId ?? null, summary: c.summary } });
}
