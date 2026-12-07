export type ClassKind = "theory" | "driving";

export interface BalanceInput {
  sales: { theoryClasses: number; drivingClasses: number }[];
  refunds: { theoryClasses: number; drivingClasses: number }[];
  attendances: {
    status: "EXPECTED" | "PRESENT" | "ABSENT" | "EXCUSED";
    lesson: { type: "THEORY" | "DRIVING" | "TRIAL"; status: "SCHEDULED" | "CANCELLED"; cardSubmittedAt: Date | null };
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
 * A class is deducted only when the teacher's attendance card says the student was
 * present or absent. Until the card is in, the booking just reserves the class.
 */
export function computeBalance(input: BalanceInput): Balance {
  const empty = (): KindBalance => ({ purchased: 0, refunded: 0, used: 0, scheduled: 0, remaining: 0, available: 0 });
  const b: Balance = { theory: empty(), driving: empty() };

  for (const s of input.sales) {
    b.theory.purchased += s.theoryClasses;
    b.driving.purchased += s.drivingClasses;
  }
  for (const r of input.refunds) {
    b.theory.refunded += r.theoryClasses;
    b.driving.refunded += r.drivingClasses;
  }
  for (const a of input.attendances) {
    const kind = KIND[a.lesson.type]; // trial classes are free
    if (!kind || a.lesson.status === "CANCELLED" || a.status === "EXCUSED") continue;
    if (a.lesson.cardSubmittedAt) {
      if (a.status === "PRESENT" || a.status === "ABSENT") b[kind].used += 1;
    } else {
      b[kind].scheduled += 1;
    }
  }
  for (const k of ["theory", "driving"] as const) {
    b[k].remaining = b[k].purchased - b[k].refunded - b[k].used;
    b[k].available = b[k].remaining - b[k].scheduled;
  }
  return b;
}
