import { addDays, localParts, parseLocal, SLOT_MIN, timeToMinutes, weekdayOf } from "./time";

/** Trial classes always last 30 minutes. */
export const TRIAL_MINUTES = 30;

/** School rule: every theory course is 12 hours. Orders give this much; a group teaches this much. */
export const THEORY_COURSE_MIN = 12 * 60;
/** One lesson can't be longer than this. */
export const MAX_LESSON_MIN = 8 * 60;

export interface Slot {
  startsAt: Date;
  endsAt: Date;
}

/** One lesson of a course plan, in Almaty wall-clock terms. */
export interface PlannedLesson {
  /** YYYY-MM-DD */
  date: string;
  /** HH:mm */
  startTime: string;
  minutes: number;
}

/** "On this weekday the group meets at this time for this long." Several per weekday are allowed. */
export interface DayPattern {
  /** ISO weekday, 1 = Monday … 7 = Sunday. */
  weekday: number;
  startTime: string;
  minutes: number;
}

export interface PlanInput {
  /** Plan from this date on (the first lesson is the first matching weekday, this day included). */
  fromDate: string;
  days: DayPattern[];
  /** Minutes to place. The last lesson is cut short if less than a full one is left. */
  minutes: number;
  /** Dates to leave out (holidays). */
  skip?: string[];
}

/**
 * Lays the given minutes out as lessons: walks the calendar from `fromDate`, puts a lesson on
 * every weekday that has a pattern, and stops when the minutes run out.
 */
export function planLessons(input: PlanInput): PlannedLesson[] {
  const days = input.days.filter((d) => d.minutes > 0).sort((a, b) => a.startTime.localeCompare(b.startTime));
  if (input.minutes <= 0 || days.length === 0) return [];
  const skip = new Set(input.skip ?? []);
  const out: PlannedLesson[] = [];
  let left = input.minutes;
  let date = input.fromDate;
  for (let i = 0; i < 730 && left > 0; i++, date = addDays(date, 1)) {
    if (skip.has(date)) continue;
    const wd = weekdayOf(date);
    for (const d of days) {
      if (d.weekday !== wd || left <= 0) continue;
      const minutes = Math.min(d.minutes, left);
      out.push({ date, startTime: d.startTime, minutes });
      left -= minutes;
    }
  }
  return out;
}

export const plannedSlot = (l: PlannedLesson): Slot => {
  const startsAt = parseLocal(l.date, l.startTime);
  return { startsAt, endsAt: new Date(startsAt.getTime() + l.minutes * 60_000) };
};

export const planMinutes = (lessons: { minutes: number }[]) => lessons.reduce((n, l) => n + l.minutes, 0);

/**
 * Problems of a plan that don't need the database: grid, length, order, overlap between its
 * own lessons, and the course budget. Returns messages for people; empty = fine.
 */
export function planProblems(lessons: PlannedLesson[], budgetMinutes: number): string[] {
  const out: string[] = [];
  if (lessons.length === 0) return ["В расписании нет ни одного занятия"];
  const slots: Slot[] = [];
  lessons.forEach((l, i) => {
    const n = i + 1;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(l.date) || !/^\d{2}:\d{2}$/.test(l.startTime)) return out.push(`Занятие ${n}: укажите дату и время`);
    if (!Number.isInteger(l.minutes) || l.minutes < SLOT_MIN || l.minutes % SLOT_MIN !== 0) out.push(`Занятие ${n}: длительность должна быть кратна ${SLOT_MIN} минутам`);
    else if (l.minutes > MAX_LESSON_MIN) out.push(`Занятие ${n}: не длиннее ${MAX_LESSON_MIN / 60} часов`);
    if (timeToMinutes(l.startTime) % SLOT_MIN !== 0) out.push(`Занятие ${n}: начало должно быть в :00 или :30`);
    slots.push(plannedSlot(l));
  });
  if (out.length) return out;
  const sorted = slots.map((s, i) => ({ s, n: i + 1 })).sort((a, b) => a.s.startsAt.getTime() - b.s.startsAt.getTime());
  for (let i = 1; i < sorted.length; i++) {
    if (overlaps(sorted[i - 1].s, sorted[i].s)) out.push(`Занятия ${sorted[i - 1].n} и ${sorted[i].n} пересекаются между собой`);
  }
  const total = planMinutes(lessons);
  if (total > budgetMinutes) out.push(`Расставлено ${total / 60} ч, а в курсе осталось только ${budgetMinutes / 60} ч`);
  return out;
}

export function overlaps(a: Slot, b: Slot): boolean {
  return a.startsAt < b.endsAt && b.startsAt < a.endsAt;
}

/**
 * Where a course stands, summed from its lessons (cancelled ones give their time back):
 * conducted = card submitted, planned = on the schedule without a card yet,
 * unplaced = hours of the curriculum that are not on the schedule at all.
 */
export function courseHours(
  totalMinutes: number,
  lessons: { startsAt: Date; endsAt: Date; status: "SCHEDULED" | "CANCELLED"; cardSubmittedAt: Date | null }[],
): { total: number; conducted: number; planned: number; placed: number; unplaced: number } {
  let conducted = 0;
  let planned = 0;
  for (const l of lessons) {
    if (l.status === "CANCELLED") continue;
    const m = Math.round((l.endsAt.getTime() - l.startsAt.getTime()) / 60_000);
    if (l.cardSubmittedAt) conducted += m;
    else planned += m;
  }
  return { total: totalMinutes, conducted, planned, placed: conducted + planned, unplaced: totalMinutes - conducted - planned };
}

/** Groups need a teacher before they start; warn from 7 days out. */
export const TEACHER_WARNING_DAYS = 7;

export function teacherWarning(
  g: { teacherId: string | null; firstLessonAt: Date; lastLessonAt?: Date | null },
  now = new Date(),
): { level: "warn" | "danger"; text: string } | null {
  if (g.teacherId) return null;
  if (g.lastLessonAt && g.lastLessonAt < now) return null;
  if (g.firstLessonAt <= now) return { level: "danger", text: "Группа уже занимается, а преподаватель не назначен" };
  // Calendar days in Almaty time: "tomorrow" is 1 no matter the hour.
  const n = Math.round((Date.parse(localParts(g.firstLessonAt).date) - Date.parse(localParts(now).date)) / 864e5);
  if (n > TEACHER_WARNING_DAYS) return null;
  const when = n === 0 ? "Старт сегодня" : n === 1 ? "Старт завтра" : `Старт через ${n} ${n < 5 ? "дня" : "дней"}`;
  return { level: "warn", text: `${when}, а преподаватель не назначен` };
}
