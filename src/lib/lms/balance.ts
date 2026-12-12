export type ClassKind = "theory" | "driving";

/**
 * Everything is counted in MINUTES, from the same lessons the schedule shows:
 * what was bought (orders), what was taught (lessons with a submitted card) and what is
 * booked ahead. Show the numbers to people with fmtHours().
 */
export interface BalanceInput {
  /** theoryMinutes: group theory bought. drivingClasses: autodrom hours with an instructor. */
  sales: { theoryMinutes: number; drivingClasses: number }[];
  refunds: { theoryMinutes: number; drivingClasses: number }[];
  attendances: {
    status: "EXPECTED" | "PRESENT" | "ABSENT" | "EXCUSED";
    lesson: { type: "THEORY" | "DRIVING" | "TRIAL"; status: "SCHEDULED" | "CANCELLED"; cardSubmittedAt: Date | null; startsAt: Date; endsAt: Date };
  }[];
}

export interface KindBalance {
  purchased: number;
  refunded: number;
  /** Lessons whose attendance card is submitted and mark the student present or absent. */
  used: number;
  /** Booked lessons not yet closed by a card (upcoming, or ended and waiting for the card). */
  scheduled: number;
  /** purchased − refunded − used: what the student still owns. */
  remaining: number;
  /** remaining − scheduled: what can still be booked or refunded. */
  available: number;
}

export type Balance = Record<ClassKind, KindBalance>;

const KIND: Record<string, ClassKind | undefined> = { THEORY: "theory", DRIVING: "driving" };

/**
 * A lesson's minutes are deducted only when the teacher's attendance card says the student
 * was present or absent. Until the card is in, the booking just reserves them.
 */
export function computeBalance(input: BalanceInput): Balance {
  const empty = (): KindBalance => ({ purchased: 0, refunded: 0, used: 0, scheduled: 0, remaining: 0, available: 0 });
  const b: Balance = { theory: empty(), driving: empty() };

  for (const s of input.sales) {
    b.theory.purchased += s.theoryMinutes;
    b.driving.purchased += s.drivingClasses * 60;
  }
  for (const r of input.refunds) {
    b.theory.refunded += r.theoryMinutes;
    b.driving.refunded += r.drivingClasses * 60;
  }
  for (const a of input.attendances) {
    const kind = KIND[a.lesson.type]; // trial classes are free
    if (!kind || a.lesson.status === "CANCELLED" || a.status === "EXCUSED") continue;
    const minutes = Math.round((a.lesson.endsAt.getTime() - a.lesson.startsAt.getTime()) / 60_000);
    if (a.lesson.cardSubmittedAt) {
      if (a.status === "PRESENT" || a.status === "ABSENT") b[kind].used += minutes;
    } else {
      b[kind].scheduled += minutes;
    }
  }
  for (const k of ["theory", "driving"] as const) {
    b[k].remaining = b[k].purchased - b[k].refunded - b[k].used;
    b[k].available = b[k].remaining - b[k].scheduled;
  }
  return b;
}
