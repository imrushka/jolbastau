// Keeps the funnel in step with what happens in the school: a booked trial, a conducted trial, a sale.
import { prisma } from "@/lib/prisma";
import { emit } from "./bus";
import { findOpenLead, logEvent, moveLead } from "./leads";

type Step =
  | { kind: "trialBooked"; when: string }
  | { kind: "trialDone" }
  | { kind: "trialMissed" }
  | { kind: "sold"; amount: number };

const TARGET = { trialBooked: "stage_trial", trialDone: "stage_trialdone" } as const;

/**
 * Moves the student's open lead forward (never backwards). Best effort: a problem here
 * must never break booking a trial or recording a sale, so it only logs.
 */
export async function leadProgress(studentId: string, step: Step, authorId?: string | null): Promise<void> {
  try {
    const leadId = await prisma.$transaction(async (tx) => {
      const contact = await tx.contact.findUnique({ where: { studentId }, select: { id: true } });
      if (!contact) return null;
      const lead = await findOpenLead(tx, contact.id);
      if (!lead) return null;

      if (step.kind === "trialMissed") {
        await logEvent(tx, lead.id, "FIELD", "Не пришёл на пробный урок", authorId);
        return lead.id;
      }
      if (step.kind === "sold") {
        const won = await tx.leadStage.findFirst({ where: { kind: "WON" } });
        if (!won) return null;
        if (lead.budget === 0 && step.amount > 0) await tx.lead.update({ where: { id: lead.id }, data: { budget: step.amount } });
        await logEvent(tx, lead.id, "FIELD", `Оформлена продажа на ${step.amount.toLocaleString("ru-RU")} ₸`, authorId);
        await moveLead(tx, { leadId: lead.id, stageId: won.id, authorId });
        return lead.id;
      }
      await logEvent(tx, lead.id, "FIELD", step.kind === "trialBooked" ? `Записан на пробный урок: ${step.when}` : "Пробный урок проведён", authorId);
      const target = await tx.leadStage.findUnique({ where: { id: TARGET[step.kind] } });
      // The stage may have been deleted in the settings; then only the note above is kept.
      if (target && target.kind === "OPEN" && (lead.stage.kind === "INBOX" || lead.stage.position < target.position)) {
        await moveLead(tx, { leadId: lead.id, stageId: target.id, authorId });
      }
      return lead.id;
    });
    if (leadId) emit({ kind: "lead", leadId });
  } catch (e) {
    console.error("[crm] lead automation failed", step.kind, e);
  }
}
