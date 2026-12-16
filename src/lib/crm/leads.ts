import type { Prisma } from "@/generated/prisma/client";
import { UserError } from "@/lib/lms/errors";

type Tx = Prisma.TransactionClient;

export const OPEN_KINDS = ["INBOX", "OPEN"] as const;

export function logEvent(tx: Tx, leadId: string, kind: string, text: string, authorId?: string | null) {
  return tx.leadEvent.create({ data: { leadId, kind, text, authorId: authorId ?? null } });
}

/** One writer per contact at a time: stops two simultaneous webhooks creating two leads. */
export function lockContact(tx: Tx, chatKey: string) {
  return tx.$executeRaw`SELECT pg_advisory_xact_lock(724002, hashtext(${chatKey}))`;
}

/** The contact's current lead (not closed), newest first. */
export function findOpenLead(tx: Tx, contactId: string) {
  return tx.lead.findFirst({
    where: { contactId, stage: { kind: { in: [...OPEN_KINDS] } } },
    orderBy: { createdAt: "desc" },
    include: { stage: true },
  });
}

/** A new chat lands in «Неразобранное», like in amoCRM. */
export async function createInboxLead(tx: Tx, contact: { id: string; name: string }, why: string) {
  const inbox = await tx.leadStage.findFirst({ where: { kind: "INBOX" } }) ?? await tx.leadStage.findFirst({ where: { kind: "OPEN" }, orderBy: { position: "asc" } });
  if (!inbox) throw new Error("No stage to put a new lead in");
  const lead = await tx.lead.create({ data: { name: contact.name, contactId: contact.id, stageId: inbox.id } });
  await logEvent(tx, lead.id, "CREATED", why);
  return lead;
}

/**
 * Moves a lead to another stage, with the rules of the funnel:
 * closing as lost needs a reason; leaving «Неразобранное» gives the lead an owner.
 */
export async function moveLead(tx: Tx, o: { leadId: string; stageId: string; lossReasonId?: string | null; authorId?: string | null; silent?: boolean }) {
  const [lead, stage] = await Promise.all([
    tx.lead.findUnique({ where: { id: o.leadId }, include: { stage: true } }),
    tx.leadStage.findUnique({ where: { id: o.stageId } }),
  ]);
  if (!lead || !stage) throw new UserError("Сделка или этап не найдены");
  if (lead.stageId === stage.id && stage.kind !== "LOST") return lead;

  let reasonName: string | null = null;
  if (stage.kind === "LOST") {
    if (!o.lossReasonId) throw new UserError("Укажите причину отказа");
    const reason = await tx.lossReason.findUnique({ where: { id: o.lossReasonId } });
    if (!reason) throw new UserError("Причина отказа не найдена");
    reasonName = reason.name;
  }
  const closed = stage.kind === "WON" || stage.kind === "LOST";
  const now = new Date();
  const updated = await tx.lead.update({
    where: { id: lead.id },
    data: {
      stageId: stage.id,
      stageChangedAt: lead.stageId === stage.id ? undefined : now,
      activityAt: now,
      closedAt: closed ? (lead.closedAt ?? now) : null,
      lossReasonId: stage.kind === "LOST" ? o.lossReasonId : null,
      // Whoever takes a lead out of «Неразобранное» becomes responsible for it.
      responsibleId: lead.responsibleId ?? (lead.stage.kind === "INBOX" && stage.kind !== "INBOX" ? (o.authorId ?? null) : null),
    },
  });
  if (!o.silent) {
    const text = lead.stageId === stage.id ? `Причина отказа: ${reasonName}` : `${lead.stage.name} → ${stage.name}${reasonName ? ` · ${reasonName}` : ""}`;
    await logEvent(tx, lead.id, "STAGE", text, o.authorId);
  }
  return updated;
}

/** Replying to a chat in «Неразобранное» accepts it: first working stage, replier is responsible. */
export async function acceptOnReply(tx: Tx, contactId: string, authorId: string | null) {
  const lead = await findOpenLead(tx, contactId);
  if (!lead) return null;
  if (lead.stage.kind !== "INBOX") {
    await tx.lead.update({ where: { id: lead.id }, data: { activityAt: new Date() } });
    return lead.id;
  }
  const first = await tx.leadStage.findFirst({ where: { kind: "OPEN" }, orderBy: { position: "asc" } });
  if (first) await moveLead(tx, { leadId: lead.id, stageId: first.id, authorId });
  return lead.id;
}

/** The client's own open deal that has no order yet (not a deal opened for somebody they brought). */
export async function findFreeLead(tx: Tx, contactId: string) {
  const contact = await tx.contact.findUnique({ where: { id: contactId }, select: { studentId: true } });
  return tx.lead.findFirst({
    where: {
      contactId, stage: { kind: { in: [...OPEN_KINDS] } }, sales: { none: { cancelledAt: null } },
      OR: [{ studentId: null }, ...(contact?.studentId ? [{ studentId: contact.studentId }] : [])],
    },
    orderBy: { createdAt: "desc" },
    include: { stage: true },
  });
}

/**
 * A new deal for a client who already has closed ones: first working stage (or `stageId`), the author is responsible.
 * If the client already has an open deal, that one is returned instead — never two open deals at once.
 * `alongside` is the one exception: a second, unrelated purchase while the first deal still waits for the rest
 * of its money. Then only an open deal without an order counts as "already there".
 */
export async function startNewDeal(tx: Tx, contact: { id: string; name: string }, o: { authorId?: string | null; /** Who looks after the deal, when that is not the author. */ responsibleId?: string | null; why: string; stageId?: string; alongside?: { id: string; number: number } }) {
  const open = o.alongside ? await findFreeLead(tx, contact.id) : await findOpenLead(tx, contact.id);
  if (open) return open;
  const wanted = o.stageId ? await tx.leadStage.findUnique({ where: { id: o.stageId } }) : null;
  const stage = wanted?.kind === "OPEN" ? wanted : await tx.leadStage.findFirst({ where: { kind: "OPEN" }, orderBy: { position: "asc" } });
  if (!stage) throw new UserError("В воронке нет рабочих этапов");
  const previous = o.alongside ?? await tx.lead.findFirst({ where: { contactId: contact.id }, orderBy: { createdAt: "desc" }, select: { id: true, number: true } });
  const lead = await tx.lead.create({ data: { name: contact.name, contactId: contact.id, stageId: stage.id, responsibleId: o.responsibleId ?? o.authorId ?? null } });
  await logEvent(tx, lead.id, "CREATED", previous ? `${o.why} (${o.alongside ? "первая сделка" : "предыдущая сделка"}: #${previous.number})` : o.why, o.authorId);
  if (previous) await logEvent(tx, previous.id, "FIELD", o.alongside ? `Ещё одна покупка: создана отдельная сделка #${lead.number}` : `Клиент вернулся: создана новая сделка #${lead.number}`, o.authorId);
  await tx.contact.update({ where: { id: contact.id }, data: { attentionAt: null } });
  return lead;
}
