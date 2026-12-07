import { addDays, localParts, parseLocal, weekdayOf } from "./time";

/** Trial classes always last 30 minutes. */
export const TRIAL_MINUTES = 30;

export interface GroupScheduleInput {
  /** Date of the first lesson, YYYY-MM-DD (Almaty). */
  firstDate: string;
  /** Regular start time, HH:mm (Almaty). */
  startTime: string;
  durationMin: number;
  /** ISO weekdays the group meets on, 1 = Monday … 7 = Sunday. */
  weekdays: number[];
  lessonCount: number;
}

export interface Slot {
  startsAt: Date;
  endsAt: Date;
}

/**
 * The first lesson is always on `firstDate`; every following lesson falls on the next
 * selected weekday, at the regular time, until `lessonCount` lessons exist.
 */
export function generateGroupSlots(input: GroupScheduleInput): Slot[] {
  const { firstDate, startTime, durationMin, lessonCount } = input;
  const weekdays = new Set(input.weekdays);
  if (lessonCount < 1) return [];
  if (weekdays.size === 0 && lessonCount > 1) throw new Error("Выберите дни недели");
  if (durationMin <= 0) throw new Error("Длительность должна быть больше нуля");

  const slots: Slot[] = [];
  let date = firstDate;
  while (slots.length < lessonCount) {
    if (slots.length === 0 || weekdays.has(weekdayOf(date))) {
      const startsAt = parseLocal(date, startTime);
      slots.push({ startsAt, endsAt: new Date(startsAt.getTime() + durationMin * 60_000) });
    }
    date = addDays(date, 1);
  }
  return slots;
}

export function overlaps(a: Slot, b: Slot): boolean {
  return a.startsAt < b.endsAt && b.startsAt < a.endsAt;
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
