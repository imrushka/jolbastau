// A trial is not closed by the clock. When its time has passed without a mark, the manager is
// asked once — a task on the deal — whether the client came. Until somebody answers, the trial
// waits («Ждёт отметки»): the deal stays on «Записан на пробный» and the teacher's time is not
// yet counted for pay.
import { prisma } from "@/lib/prisma";
import { emit } from "@/lib/crm/bus";
import { OUTCOME_TASK } from "./trial-rules";
import { fmtRange } from "./time";

async function askOne(id: string): Promise<void> {
  const leadId = await prisma.$transaction(async (tx) => {
    // Only one caller asks, however many ticks overlap.
    const claim = await tx.lesson.updateMany({
      where: { id, type: "TRIAL", status: "SCHEDULED", cardSubmittedAt: null, noShowAt: null, outcomeAskedAt: null, endsAt: { lte: new Date() } },
      data: { outcomeAskedAt: new Date() },
    });
    if (!claim.count) return null;
    const l = await tx.lesson.findUniqueOrThrow({ where: { id }, select: { leadId: true, startsAt: true, endsAt: true, lead: { select: { responsibleId: true, closedAt: true } } } });
    if (!l.leadId || !l.lead || l.lead.closedAt) return l.leadId;
    await tx.leadTask.create({
      data: { leadId: l.leadId, text: `${OUTCOME_TASK} ${fmtRange(l.startsAt, l.endsAt)}: был или не пришёл`, dueAt: new Date(), assigneeId: l.lead.responsibleId },
    });
    return l.leadId;
  });
  // The card changes from «Идёт сейчас» to «Ждёт отметки» on every open board.
  if (leadId) emit({ kind: "lead", leadId });
}

/** Asks for the mark of every trial whose time has passed. Safe to call as often as you like. */
export async function askTrialOutcomes(): Promise<void> {
  const due = await prisma.lesson.findMany({
    where: { type: "TRIAL", status: "SCHEDULED", cardSubmittedAt: null, noShowAt: null, outcomeAskedAt: null, endsAt: { lte: new Date() } },
    orderBy: { endsAt: "asc" },
    take: 50,
    select: { id: true },
  });
  for (const { id } of due) {
    try {
      await askOne(id);
    } catch (e) {
      console.error("[lms] asking for a trial's outcome failed", id, e);
    }
  }
}
