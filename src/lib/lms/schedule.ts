import { addDays, parseLocal, weekdayOf } from "./time";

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
