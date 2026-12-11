import { prisma } from "@/lib/prisma";
import { UserError } from "@/lib/lms/errors";
import { route } from "@/lib/crm/api";
import { emit } from "@/lib/crm/bus";
import { lockContact, startNewDeal } from "@/lib/crm/leads";

/** «Новая сделка» on a closed deal: the same client starts the funnel again. The closed deal stays as it is. */
export const POST = route<{ id: string }>(async (_req, viewer, { id }) => {
  const result = await prisma.$transaction(async (tx) => {
    const lead = await tx.lead.findUnique({ where: { id }, include: { contact: true } });
    if (!lead) throw new UserError("Сделка не найдена");
    await lockContact(tx, `${lead.contact.chatType}:${lead.contact.chatId}`);
    return startNewDeal(tx, lead.contact, { authorId: viewer.id, why: "Новая сделка создана из чата" });
  });
  emit({ kind: "lead", leadId: result.id, contactId: result.contactId });
  return { id: result.id };
});
