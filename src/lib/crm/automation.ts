// Keeps the funnel in step with what happens in the school: a booked trial, a conducted trial.
// Sales move the deal through src/lib/lms/orders.ts (payments decide the stage).
import { prisma } from "@/lib/prisma";
import { emit } from "./bus";
import { findOpenLead, logEvent, moveLead, startNewDeal } from "./leads";

type Step =
  | { kind: "trialBooked"; when: string }
  | { kind: "trialDone" }
  | { kind: "trialMissed" };

/** «Пробный не пройден» = the client did not show up. After a conducted trial the client is deciding. */
const NO_SHOW = "stage_trialdone";
const TARGET = { trialBooked: "stage_trial", trialMissed: NO_SHOW, trialDone: "stage_deciding" } as const;
const NOTE = { trialMissed: "Не пришёл на пробный урок", trialDone: "Пробный урок проведён" } as const;

/**
 * Moves the student's open lead along the funnel. Best effort: a problem here
 * must never break booking a trial or recording a sale, so it only logs.
 */
export async function leadProgress(studentId: string, step: Step, authorId?: string | null): Promise<void> {
  try {
    const leadId = await prisma.$transaction(async (tx) => {
      const contact = await tx.contact.findUnique({ where: { studentId }, select: { id: true, name: true } });
      if (!contact) return null;
      let lead = await findOpenLead(tx, contact.id);
      // A client whose deals are all closed is booked for a trial: that is a new sale, so the funnel gets a new deal.
      if (!lead && step.kind === "trialBooked" && (await tx.lead.count({ where: { contactId: contact.id } })) > 0) {
        await startNewDeal(tx, contact, { authorId, why: "Клиент снова записан на пробный урок", stageId: TARGET.trialBooked });
        lead = await findOpenLead(tx, contact.id);
      }
      if (!lead) return null;

      await logEvent(tx, lead.id, "FIELD", step.kind === "trialBooked" ? `Записан на пробный урок: ${step.when}` : NOTE[step.kind], authorId);
      const target = await tx.leadStage.findUnique({ where: { id: TARGET[step.kind] } });
      // The stage may have been deleted in the settings; then only the note above is kept.
      // Forward only — except that a client who missed a trial and books another one goes back to «Записан».
      const rebooked = step.kind === "trialBooked" && lead.stageId === NO_SHOW;
      if (target && target.kind === "OPEN" && (lead.stage.kind === "INBOX" || lead.stage.position < target.position || rebooked)) {
        await moveLead(tx, { leadId: lead.id, stageId: target.id, authorId });
      }
      return lead.id;
    });
    if (leadId) emit({ kind: "lead", leadId });
  } catch (e) {
    console.error("[crm] lead automation failed", step.kind, e);
  }
}
