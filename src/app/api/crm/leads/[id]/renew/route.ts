import { prisma } from "@/lib/prisma";
import { UserError } from "@/lib/lms/errors";
import { route } from "@/lib/crm/api";
import { emit } from "@/lib/crm/bus";
import { lockContact, startNewDeal } from "@/lib/crm/leads";
import { DECIDING_STAGE } from "@/lib/lms/trial-rules";

/** How long the new deal can be taken back with «Отменить». */
const UNDO_MS = 2 * 60_000;

/**
 * «Новая сделка»: the same client starts the funnel again. The deal it is pressed on stays as it is.
 * On a closed deal this is a returning client. On an open deal that already has an order it is a second,
 * unrelated purchase (say, autodrom hours next to the school course): both deals then live side by side.
 */
export const POST = route<{ id: string }>(async (_req, viewer, { id }) => {
  const started = Date.now();
  const result = await prisma.$transaction(async (tx) => {
    const lead = await tx.lead.findUnique({ where: { id }, include: { contact: true, sales: { where: { cancelledAt: null }, select: { id: true } } } });
    if (!lead) throw new UserError("Сделка не найдена");
    await lockContact(tx, `${lead.contact.chatType}:${lead.contact.chatId}`);
    if (lead.closedAt) return startNewDeal(tx, lead.contact, { authorId: viewer.id, why: "Новая сделка создана из чата" });
    if (lead.sales.length === 0) throw new UserError("В этой сделке ещё нет заказа — оформите продажу в ней. Вторая сделка нужна только для отдельной покупки.");
    if (lead.studentId && lead.studentId !== lead.contact.studentId) throw new UserError("Эта сделка открыта для другого человека — отдельную покупку оформите из его собственной сделки");
    return startNewDeal(tx, lead.contact, { authorId: viewer.id, why: "Отдельная покупка того же клиента", stageId: DECIDING_STAGE, alongside: { id: lead.id, number: lead.number } });
  });
  emit({ kind: "lead", leadId: result.id, contactId: result.contactId });
  return { id: result.id, created: result.createdAt.getTime() >= started - 1000 };
});

/** Takes back a deal that was just started by mistake: only the author, only for a short while, only while it is empty. */
export const DELETE = route<{ id: string }>(async (_req, viewer, { id }) => {
  const contactId = await prisma.$transaction(async (tx) => {
    const lead = await tx.lead.findUnique({ where: { id }, include: { events: { where: { kind: "CREATED" }, select: { authorId: true } }, sales: { select: { id: true } }, trials: { select: { id: true } } } });
    if (!lead) return null;
    if (Date.now() - lead.createdAt.getTime() > UNDO_MS || lead.events[0]?.authorId !== viewer.id) throw new UserError("Отменить можно только что созданную вами сделку");
    if (lead.sales.length || lead.trials.length) throw new UserError("По сделке уже есть заказ или пробный — её нельзя убрать");
    if ((await tx.lead.count({ where: { contactId: lead.contactId } })) < 2) throw new UserError("Это единственная сделка клиента");
    await tx.leadEvent.deleteMany({ where: { lead: { contactId: lead.contactId }, text: { endsWith: `сделка #${lead.number}` }, createdAt: { gte: new Date(lead.createdAt.getTime() - 5000) } } });
    await tx.lead.delete({ where: { id } });
    return lead.contactId;
  });
  if (contactId) emit({ kind: "lead", leadId: id, contactId });
  return { ok: true };
});
