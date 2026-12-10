import { prisma } from "@/lib/prisma";
import { UserError } from "@/lib/lms/errors";
import { body, route } from "@/lib/crm/api";
import { emit } from "@/lib/crm/bus";
import { lockContact, logEvent } from "@/lib/crm/leads";
import { formatPhone, normalizePhone } from "@/lib/crm/phone";

/** Create a deal by hand (a client who called or walked in). */
export const POST = route(async (req, viewer) => {
  const b = await body<{ name?: string; contactName?: string; phone?: string; budget?: number; stageId?: string }>(req);
  const phone = normalizePhone(String(b.phone ?? ""));
  if (!phone) throw new UserError("Введите номер телефона клиента, например +7 707 123 45 67");
  const contactName = String(b.contactName ?? "").trim() || formatPhone(phone);
  const budget = Math.max(0, Math.round(Number(b.budget) || 0));

  const lead = await prisma.$transaction(async (tx) => {
    await lockContact(tx, `whatsapp:${phone}`);
    const stage = (b.stageId && (await tx.leadStage.findUnique({ where: { id: b.stageId } }))) || (await tx.leadStage.findFirst({ where: { kind: "OPEN" }, orderBy: { position: "asc" } }));
    if (!stage) throw new UserError("В воронке нет этапов");
    if (stage.kind === "LOST") throw new UserError("Нельзя создать сделку сразу в отказе");
    const contact = await tx.contact.upsert({
      where: { chatType_chatId: { chatType: "whatsapp", chatId: phone } },
      create: { name: contactName, phone, chatType: "whatsapp", chatId: phone },
      update: {},
    });
    const created = await tx.lead.create({
      data: {
        name: String(b.name ?? "").trim() || contact.name, budget, contactId: contact.id, stageId: stage.id,
        responsibleId: stage.kind === "INBOX" ? null : viewer.id, closedAt: stage.kind === "WON" ? new Date() : null,
      },
    });
    await logEvent(tx, created.id, "CREATED", "Сделка создана вручную", viewer.id);
    return created;
  });
  emit({ kind: "lead", leadId: lead.id });
  return { id: lead.id };
});
