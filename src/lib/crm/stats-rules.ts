/** Pure maths behind the «Статистика» page — no database, so it is covered by tests. */
import { localParts } from "@/lib/lms/time";

/** One wait of a client: the first message after our last reply, and the reply that ended the wait. */
export interface Wait {
  asked: Date;
  answered: Date | null;
  authorId: string | null;
}

export interface AnswerSummary {
  /** Waits that got a reply. */
  answered: number;
  /** Waits still without a reply. */
  open: number;
  meanMs: number | null;
  medianMs: number | null;
  /** Share of replied waits answered within 5 and 15 minutes, 0–100. */
  within5: number | null;
  within15: number | null;
}

export const pct = (part: number, whole: number) => (whole ? Math.round((part / whole) * 100) : null);

/** Mean, median and speed shares over a set of waits. */
export function summarize(waits: Wait[]): AnswerSummary {
  const ms = waits.filter((w) => w.answered).map((w) => w.answered!.getTime() - w.asked.getTime()).sort((a, b) => a - b);
  const n = ms.length;
  return {
    answered: n,
    open: waits.length - n,
    meanMs: n ? ms.reduce((a, b) => a + b, 0) / n : null,
    medianMs: n ? (n % 2 ? ms[(n - 1) / 2] : (ms[n / 2 - 1] + ms[n / 2]) / 2) : null,
    within5: pct(ms.filter((x) => x <= 5 * 60_000).length, n),
    within15: pct(ms.filter((x) => x <= 15 * 60_000).length, n),
  };
}

/** "45 сек", "12 мин", "3 ч 05 мин", "2 дн 4 ч". */
export function fmtWait(ms: number | null): string {
  if (ms === null) return "—";
  const sec = Math.round(ms / 1000);
  if (sec < 60) return `${sec} сек`;
  const min = Math.round(sec / 60);
  if (min < 60) return `${min} мин`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h} ч ${String(min % 60).padStart(2, "0")} мин`;
  return `${Math.floor(h / 24)} дн ${h % 24} ч`;
}

/** The message came while the school answers chats (09:00–21:00 Almaty). */
export const inWorkHours = (d: Date) => {
  const h = Number(localParts(d).time.slice(0, 2));
  return h >= 9 && h < 21;
};
