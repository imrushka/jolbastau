// Outbox: a message is saved first and only then sent, so it can never be silently lost.
// Every outcome ends in SENT or a loud FAILED the manager sees in the chat.
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { UserError } from "@/lib/lms/errors";
import { emit } from "./bus";
import { applyStatus } from "./inbound";
import { acceptOnReply, lockContact } from "./leads";
import { AMBIGUOUS_RETRY_MS, decideRetry, errorText, preview, TEMPLATE_TEXT_MAX, templateText, windowOpen } from "./rules";
import { universalTemplate } from "./templates";
import { getSettings } from "./settings";
import { sendMessage } from "./wazzup";

const LOCK_MS = 40_000;
const UNCONFIRMED = "Не удалось подтвердить отправку. Проверьте в WhatsApp, дошло ли сообщение, и при необходимости отправьте ещё раз.";

// Messages of one chat go to Wazzup strictly one after another, in the order they were written.
const g = globalThis as unknown as { crmChains?: Map<string, Promise<void>> };
const chains: Map<string, Promise<void>> = (g.crmChains ??= new Map());

function inOrder(contactId: string, job: () => Promise<void>): Promise<void> {
  const next = (chains.get(contactId) ?? Promise.resolve()).then(job).catch((e: unknown) => console.error("[crm] send failed", e));
  chains.set(contactId, next);
  void next.finally(() => { if (chains.get(contactId) === next) chains.delete(contactId); });
  return next;
}

export interface NewMessage {
  /** Generated in the browser: sending the same id twice creates one message. */
  id: string;
  contactId: string;
  authorId: string | null;
  text?: string | null;
  contentUri?: string | null;
  fileName?: string | null;
  type?: string;
}

/** Saves the message as QUEUED and starts sending. Resolves when Wazzup has answered (or a retry is scheduled). */
export async function queueMessage(m: NewMessage): Promise<void> {
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(m.id)) throw new UserError("Неверный идентификатор сообщения");
  let text = m.text?.trim() || null;
  if (!text && !m.contentUri) throw new UserError("Пустое сообщение");
  if (text && m.contentUri) throw new UserError("Текст и файл отправляются отдельными сообщениями");
  if (text && text.length > 4000) throw new UserError("Сообщение длиннее 4000 символов");

  // Asked before the transaction: the answer is remembered, but the first lookup goes to Wazzup.
  const template = await universalTemplate();
  const created = await prisma.$transaction(async (tx) => {
    const contact = await tx.contact.findUnique({ where: { id: m.contactId } });
    if (!contact) throw new UserError("Чат не найден");
    await lockContact(tx, `${contact.chatType}:${contact.chatId}`);
    if (await tx.message.findUnique({ where: { id: m.id }, select: { id: true } })) return null; // the browser repeated the request
    const now = new Date();
    // Outside the 24-hour window only a template reaches the client: the text goes in the universal one, a file cannot.
    if (template && contact.chatType === "whatsapp" && !windowOpen(contact.lastInboundAt, now)) {
      if (m.contentUri) throw new UserError("Клиент не писал больше 24 часов — файл WhatsApp не доставит. Отправьте текст: он уйдёт шаблоном, а файл — когда клиент ответит.");
      text = templateText(text ?? "");
      if (text.length > TEMPLATE_TEXT_MAX) throw new UserError(`Клиент не писал больше 24 часов — сообщение уйдёт шаблоном, а в нём помещается до ${TEMPLATE_TEXT_MAX} символов (сейчас ${text.length}).`);
    }
    const type = m.type ?? "text";
    await tx.message.create({
      data: { id: m.id, contactId: contact.id, out: true, type, text, contentUri: m.contentUri ?? null, fileName: m.fileName ?? null, status: "QUEUED", authorId: m.authorId, sentAt: now },
    });
    await tx.contact.update({
      where: { id: contact.id },
      data: { lastMessageAt: now, lastMessageText: preview({ type, text, fileName: m.fileName }), lastMessageOut: true, lastMessageStatus: "QUEUED", unread: 0, attentionAt: null },
    });
    const leadId = await acceptOnReply(tx, contact.id, m.authorId);
    return { leadId };
  });
  if (!created) return;
  emit({ kind: "message", contactId: m.contactId, leadId: created.leadId ?? undefined });
  await inOrder(m.contactId, () => attemptSend(m.id));
}

async function finish(id: string, contactId: string, sentAt: Date, data: Prisma.MessageUpdateManyMutationInput) {
  await prisma.message.updateMany({ where: { id, status: "QUEUED" }, data: { ...data, lockedUntil: null } });
  if (data.status) await prisma.contact.updateMany({ where: { id: contactId, lastMessageAt: sentAt, lastMessageOut: true }, data: { lastMessageStatus: data.status as "SENT" | "FAILED" } });
  emit({ kind: "message", contactId });
}

/** One attempt to hand a queued message to Wazzup. Safe to call concurrently: only one caller wins the lock. */
export async function attemptSend(id: string): Promise<void> {
  const before = await prisma.message.findUnique({ where: { id }, include: { contact: true } });
  if (!before || before.status !== "QUEUED") return;
  const now = new Date();
  const free = { id, status: "QUEUED" as const, OR: [{ lockedUntil: null }, { lockedUntil: { lt: now } }] };

  // An earlier attempt may have reached Wazzup (timeout, or the server restarted mid-send).
  // Past Wazzup's 60-second duplicate guard a blind retry could deliver the message twice — stop and tell the manager.
  if (before.ambiguousAt && now.getTime() - before.ambiguousAt.getTime() > AMBIGUOUS_RETRY_MS) {
    const done = await prisma.message.updateMany({ where: free, data: { status: "FAILED", errorCode: "UNCONFIRMED", errorText: UNCONFIRMED, nextAttemptAt: null, lockedUntil: null } });
    if (done.count) {
      await prisma.contact.updateMany({ where: { id: before.contactId, lastMessageAt: before.sentAt, lastMessageOut: true }, data: { lastMessageStatus: "FAILED" } });
      emit({ kind: "message", contactId: before.contactId });
    }
    return;
  }

  // Assume the worst (it reached Wazzup) until the attempt proves otherwise.
  const claim = await prisma.message.updateMany({
    where: free,
    data: { lockedUntil: new Date(now.getTime() + LOCK_MS), attempts: { increment: 1 }, ambiguousAt: before.ambiguousAt ?? now },
  });
  if (!claim.count) return;

  const settings = await getSettings();
  if (!settings.apiKey || !settings.channelId) {
    return finish(id, before.contactId, before.sentAt, { status: "FAILED", errorCode: "NOT_CONNECTED", errorText: "Wazzup не подключён — сообщение не отправлено", nextAttemptAt: null, ambiguousAt: null });
  }

  // No message from the client in the last 24 hours: WhatsApp Business delivers a template only.
  const template = !before.contentUri && before.contact.chatType === "whatsapp" && !windowOpen(before.contact.lastInboundAt, now) ? await universalTemplate() : null;
  const outcome = await sendMessage(settings.apiKey, {
    channelId: settings.channelId,
    chatType: before.contact.chatType,
    chatId: before.contact.chatId,
    crmMessageId: id,
    ...(before.contentUri ? { contentUri: before.contentUri } : template ? { templateId: template.guid, templateValues: [templateText(before.text ?? "")] } : { text: before.text ?? "" }),
  });

  if (outcome.kind === "ok") {
    await storeSent(id, before.contactId, before.sentAt, outcome.wazzupId);
    emit({ kind: "message", contactId: before.contactId });
    return;
  }
  if (outcome.kind === "rejected") {
    return finish(id, before.contactId, before.sentAt, { status: "FAILED", errorCode: outcome.code, errorText: errorText(outcome.code, outcome.description), nextAttemptAt: null });
  }
  const decision = decideRetry({ outcome, attempts: before.attempts + 1, createdAt: before.createdAt, ambiguousAt: before.ambiguousAt, now: new Date() });
  if ("fail" in decision) {
    return finish(id, before.contactId, before.sentAt, {
      status: "FAILED", nextAttemptAt: null,
      errorCode: outcome.kind === "unknown" ? "UNCONFIRMED" : "NO_CONNECTION",
      errorText: outcome.kind === "unknown" ? UNCONFIRMED : `${decision.fail}. Сообщение не отправлено.`,
    });
  }
  await prisma.message.updateMany({ where: { id, status: "QUEUED" }, data: { lockedUntil: null, nextAttemptAt: decision.retryAt, ambiguousAt: decision.ambiguousAt } });
}

/** Marks the message sent and applies any delivery status that overtook our own request. */
async function storeSent(id: string, contactId: string, sentAt: Date, wazzupId: string | null) {
  await prisma.$transaction(async (tx) => {
    if (wazzupId) {
      // If Wazzup's echo of this very message was stored first, ours replaces it.
      const echo = await tx.message.findUnique({ where: { wazzupId }, select: { id: true } });
      if (echo && echo.id !== id) await tx.message.delete({ where: { id: echo.id } });
    }
    await tx.message.updateMany({ where: { id, status: "QUEUED" }, data: { status: "SENT", wazzupId, lockedUntil: null, nextAttemptAt: null, errorCode: null, errorText: null } });
    await tx.contact.updateMany({ where: { id: contactId, lastMessageAt: sentAt, lastMessageOut: true, lastMessageStatus: "QUEUED" }, data: { lastMessageStatus: "SENT" } });
    if (wazzupId) {
      const pending = await tx.pendingStatus.findUnique({ where: { wazzupId } });
      if (pending) {
        await applyStatus(tx, wazzupId, pending.status, { error: pending.errorCode ?? undefined, description: pending.errorText ?? undefined });
        await tx.pendingStatus.delete({ where: { wazzupId } });
      }
    }
  });
}

/** The manager pressed «Повторить» on a failed message. */
export async function retryMessage(id: string): Promise<void> {
  const msg = await prisma.message.findUnique({ where: { id } });
  if (!msg || !msg.out) throw new UserError("Сообщение не найдено");
  const reset = await prisma.message.updateMany({
    where: { id, status: "FAILED" },
    data: { status: "QUEUED", attempts: 0, nextAttemptAt: null, lockedUntil: null, ambiguousAt: null, errorCode: null, errorText: null },
  });
  if (!reset.count) return;
  await prisma.contact.updateMany({ where: { id: msg.contactId, lastMessageAt: msg.sentAt, lastMessageOut: true }, data: { lastMessageStatus: "QUEUED" } });
  emit({ kind: "message", contactId: msg.contactId });
  await inOrder(msg.contactId, () => attemptSend(id));
}

/** Picks up messages waiting for a retry (or orphaned by a restart). Called by the worker. */
export async function flushOutbox(): Promise<void> {
  const now = new Date();
  const due = await prisma.message.findMany({
    where: {
      status: "QUEUED",
      AND: [
        { OR: [{ lockedUntil: null }, { lockedUntil: { lt: now } }] },
        { OR: [{ nextAttemptAt: { lte: now } }, { nextAttemptAt: null, createdAt: { lt: new Date(now.getTime() - 20_000) } }] },
      ],
    },
    orderBy: { createdAt: "asc" },
    take: 25,
    select: { id: true, contactId: true },
  });
  await Promise.all(due.map((m) => inOrder(m.contactId, () => attemptSend(m.id))));
}
