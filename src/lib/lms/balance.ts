export type ClassKind = "theory" | "driving";

export interface BalanceInput {
  sales: { theoryClasses: number; drivingClasses: number }[];
  refunds: { theoryClasses: number; drivingClasses: number }[];
  attendances: {
    status: "EXPECTED" | "PRESENT" | "ABSENT" | "EXCUSED";
    lesson: { type: "THEORY" | "DRIVING" | "TRIAL"; status: "SCHEDULED" | "CANCELLED"; endsAt: Date };
  }[];
}

export interface KindBalance {
  purchased: number;
  refunded: number;
  /** Lessons that already happened (absent counts, excused does not). */
  used: number;
  /** Future lessons the student is booked into. */
  scheduled: number;
  /** purchased − refunded − used: what the student still owns. */
  remaining: number;
  /** remaining − scheduled: what can still be booked or refunded. */
  available: number;
}

export type Balance = Record<ClassKind, KindBalance>;

const KIND: Record<string, ClassKind | undefined> = { THEORY: "theory", DRIVING: "driving" };

export function computeBalance(input: BalanceInput, now = new Date()): Balance {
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
    if (a.lesson.endsAt <= now) b[kind].used += 1;
    else b[kind].scheduled += 1;
  }
  for (const k of ["theory", "driving"] as const) {
    b[k].remaining = b[k].purchased - b[k].refunded - b[k].used;
    b[k].available = b[k].remaining - b[k].scheduled;
  }
  return b;
}
