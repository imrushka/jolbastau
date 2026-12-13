// Trials have no attendance card. When a trial's time has passed it is closed by the clock:
// the client is taken as present unless a manager said otherwise, the teacher's time is
// recorded for pay, and the deal moves on to «Принимают решение».
import { prisma } from "@/lib/prisma";
import { leadProgress } from "@/lib/crm/automation";
import { logChange } from "./course";

async function settleOne(id: string): Promise<void> {
  const done = await prisma.$transaction(async (tx) => {
    const l = await tx.lesson.findUnique({ where: { id }, include: { teacher: { select: { hourlyRate: true } }, attendances: { select: { studentId: true } } } });
    if (!l || l.type !== "TRIAL" || l.status !== "SCHEDULED" || l.cardSubmittedAt || l.endsAt > new Date()) return null;
    const minutes = Math.round((l.endsAt.getTime() - l.startsAt.getTime()) / 60_000);
    // Only one caller closes it, however many ticks overlap.
    const claim = await tx.lesson.updateMany({
      where: { id, cardSubmittedAt: null, status: "SCHEDULED" },
      data: { cardSubmittedAt: new Date(), ...(l.teacher ? { paidMinutes: minutes, paidRate: l.teacher.hourlyRate } : {}) },
    });
    if (!claim.count) return null;
    const came = !l.noShowAt;
    await tx.attendance.updateMany({ where: { lessonId: id, status: "EXPECTED" }, data: { status: came ? "PRESENT" : "ABSENT" } });
    if (came) await logChange(tx, { branchId: l.branchId, lessonId: id, authorId: null, summary: "Пробный прошёл — закрыт по времени, без карточки посещаемости" });
    return { came, leadId: l.leadId, studentIds: l.attendances.map((a) => a.studentId) };
  });
  if (done?.came) for (const studentId of done.studentIds) await leadProgress(studentId, { kind: "trialDone" }, null, done.leadId);
}

/** Closes every trial whose time has passed. Safe to call as often as you like. */
export async function settleTrials(): Promise<void> {
  const due = await prisma.lesson.findMany({
    where: { type: "TRIAL", status: "SCHEDULED", cardSubmittedAt: null, endsAt: { lte: new Date() } },
    orderBy: { endsAt: "asc" },
    take: 50,
    select: { id: true },
  });
  for (const { id } of due) {
    try {
      await settleOne(id);
    } catch (e) {
      console.error("[lms] closing a trial failed", id, e);
    }
  }
}
