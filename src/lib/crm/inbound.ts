// Turns Wazzup webhooks into contacts, leads and messages. Safe to run twice on the same payload.
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { emit, type CrmEvent } from "./bus";
import { createInboxLead, findOpenLead, lockContact } from "./leads";
import { looksLikePhone, formatPhone } from "./phone";
import { errorText, nextStatus, preview, type OutStatus } from "./rules";
import { setSettings } from "./settings";

interface WzMessage {
  messageId?: string; channelId?: string; chatType?: string; chatId?: string; dateTime?: string; type?: string;
  isEcho?: boolean; text?: string; contentUri?: string; status?: string; authorName?: string;
  contact?: { name?: string; avatarUri?: string; phone?: string };
  error?: { error?: string; description?: string };
  isEdited?: boolean; isDeleted?: boolean;
}
interface WzStatus { messageId?: string; status?: string; timestamp?: string; error?: { error?: string; description?: string } }
interface WzChannel { channelId?: string; state?: string }
export interface WzPayload { test?: boolean; messages?: WzMessage[]; statuses?: WzStatus[]; channelsUpdates?: WzChannel[] }

/** Chats we handle: one-to-one conversations (groups are ignored). */
const DIRECT = new Set(["whatsapp", "telegram", "instagram", "viber", "vk", "avito", "max"]);

function fileNameFrom(uri: string | undefined): string | null {
  if (!uri) return null;
  try {
    const u = new URL(uri);
    return u.searchParams.get("filename") ?? (u.pathname.split("/").pop() || null);
  } catch { return null; }
}

function parseDate(s: string | undefined): Date {
  const d = s ? new Date(s) : new Date();
  const now = Date.now();
  // A broken or future timestamp must not push a message to the wrong end of the chat.
  return Number.isNaN(d.getTime()) || d.getTime() > now + 60_000 ? new Date(now) : d;
}

async function handleMessage(m: WzMessage, channelId: string | null): Promise<CrmEvent | null> {
  if (!m.messageId || !m.chatId || !m.chatType || !DIRECT.has(m.chatType)) return null;
  if (channelId && m.channelId && m.channelId !== channelId) return null; // another number of the same Wazzup account
  const out = m.isEcho === true;
  const sentAt = parseDate(m.dateTime);
  const type = m.type ?? "text";

  return prisma.$transaction(async (tx) => {
    await lockContact(tx, `${m.chatType}:${m.chatId}`);

    const existing = await tx.message.findUnique({ where: { wazzupId: m.messageId } });
    if (existing) {
      // A repeat, an edit or a deletion of a message we already have.
      const data: Prisma.MessageUpdateInput = {};
      if (m.isDeleted) data.isDeleted = true;
      if (m.isEdited) { data.isEdited = true; if (m.text != null) data.text = m.text; }
      if (existing.out && m.status) {
        const s = nextStatus(existing.status as OutStatus, m.status);
        if (s !== existing.status) data.status = s;
      }
      if (Object.keys(data).length === 0) return null;
      await tx.message.update({ where: { id: existing.id }, data });
      const c = await tx.contact.findUnique({ where: { id: existing.contactId }, select: { lastMessageAt: true } });
      if (c?.lastMessageAt && c.lastMessageAt.getTime() === existing.sentAt.getTime() && (data.text != null || data.isDeleted)) {
        await tx.contact.update({ where: { id: existing.contactId }, data: { lastMessageText: preview({ type, text: m.text ?? existing.text, isDeleted: !!m.isDeleted }) } });
      }
      return { kind: "message", contactId: existing.contactId } satisfies CrmEvent;
    }
    if (m.isDeleted) return null; // deleted before we ever saw it

    const given = (m.contact?.name ?? "").trim();
    const phone = m.chatType === "whatsapp" || m.chatType === "viber" ? m.chatId! : (m.contact?.phone ?? null);
    const fallbackName = phone ? formatPhone(phone) : m.chatId!;
    const name = given && !looksLikePhone(given) ? given : fallbackName;

    let contact = await tx.contact.findUnique({ where: { chatType_chatId: { chatType: m.chatType!, chatId: m.chatId! } } });
    if (!contact) {
      contact = await tx.contact.create({ data: { name, phone, chatType: m.chatType!, chatId: m.chatId!, avatarUrl: m.contact?.avatarUri ?? null } });
    } else if ((looksLikePhone(contact.name) && name !== contact.name && !out) || (!contact.avatarUrl && m.contact?.avatarUri)) {
      // Learn the WhatsApp profile name, but never overwrite a name someone typed in.
      contact = await tx.contact.update({
        where: { id: contact.id },
        data: { name: looksLikePhone(contact.name) && !out ? name : undefined, avatarUrl: contact.avatarUrl ?? m.contact?.avatarUri ?? undefined },
      });
    }

    const failed = m.status === "error";
    await tx.message.create({
      data: {
        contactId: contact.id, out, type, text: m.text ?? null, contentUri: m.contentUri ?? null, fileName: fileNameFrom(m.contentUri),
        wazzupId: m.messageId, sentAt, isEdited: !!m.isEdited,
        status: !out ? "INBOUND" : failed ? "FAILED" : nextStatus("SENT", m.status ?? "sent"),
        errorCode: failed ? (m.error?.error ?? null) : null,
        errorText: failed ? errorText(m.error?.error, m.error?.description) : null,
        authorName: out ? (m.authorName ?? "WhatsApp") : null,
      },
    });

    const newest = !contact.lastMessageAt || sentAt >= contact.lastMessageAt;
    await tx.contact.update({
      where: { id: contact.id },
      data: {
        ...(newest ? { lastMessageAt: sentAt, lastMessageText: preview({ type, text: m.text, fileName: fileNameFrom(m.contentUri) }), lastMessageOut: out, lastMessageStatus: out ? "SENT" : "INBOUND" } : {}),
        ...(out ? {} : { unread: { increment: 1 }, lastInboundAt: !contact.lastInboundAt || sentAt > contact.lastInboundAt ? sentAt : undefined }),
      },
    });

    const lead = await findOpenLead(tx, contact.id);
    if (!lead) {
      const closed = await tx.lead.findFirst({ where: { contactId: contact.id }, orderBy: { createdAt: "desc" }, select: { id: true } });
      if (!closed) {
        const created = await createInboxLead(tx, contact, out ? "Первое сообщение клиенту в WhatsApp" : "Клиент написал в WhatsApp");
        return { kind: "message", contactId: contact.id, leadId: created.id, inbound: !out } satisfies CrmEvent;
      }
      // Every deal of this client is closed. No new deal by itself: the closed one shows up in «Неразобранное»
      // until a manager answers, dismisses it, or presses «Новая сделка».
      await tx.contact.update({ where: { id: contact.id }, data: { attentionAt: out ? null : new Date() } });
      await tx.lead.update({ where: { id: closed.id }, data: { activityAt: new Date() } });
      return { kind: "message", contactId: contact.id, leadId: closed.id, inbound: !out } satisfies CrmEvent;
    }
    // One chat can carry several open deals (a client and the friend they brought): the message belongs to all of them.
    await tx.lead.updateMany({ where: { contactId: contact.id, stage: { kind: { in: ["INBOX", "OPEN"] } } }, data: { activityAt: new Date() } });
    return { kind: "message", contactId: contact.id, leadId: lead.id, inbound: !out } satisfies CrmEvent;
  }, { timeout: 15_000 });
}

/** Applies a delivery status; returns the contact to refresh, or null if the message is not ours (yet). */
export async function applyStatus(tx: Prisma.TransactionClient, wazzupId: string, status: string, error?: { error?: string; description?: string } | null): Promise<string | null> {
  const msg = await tx.message.findUnique({ where: { wazzupId } });
  if (!msg || !msg.out) return null;
  const s = nextStatus(msg.status as OutStatus, status);
  if (s === msg.status) return msg.contactId;
  await tx.message.update({
    where: { id: msg.id },
    data: { status: s, errorCode: s === "FAILED" ? (error?.error ?? null) : null, errorText: s === "FAILED" ? errorText(error?.error, error?.description) : null },
  });
  await tx.contact.updateMany({ where: { id: msg.contactId, lastMessageAt: msg.sentAt, lastMessageOut: true }, data: { lastMessageStatus: s } });
  return msg.contactId;
}

async function handleStatus(s: WzStatus): Promise<CrmEvent | null> {
  if (!s.messageId || !s.status) return null;
  const contactId = await prisma.$transaction(async (tx) => {
    const id = await applyStatus(tx, s.messageId!, s.status!, s.error);
    if (id === null) {
      // Wazzup can report "sent" before our own request to it has returned the message id.
      const known = await tx.message.findUnique({ where: { wazzupId: s.messageId }, select: { id: true } });
      if (!known) {
        await tx.pendingStatus.upsert({
          where: { wazzupId: s.messageId! },
          create: { wazzupId: s.messageId!, status: s.status!, errorCode: s.error?.error ?? null, errorText: s.error?.description ?? null },
          update: { status: s.status!, errorCode: s.error?.error ?? null, errorText: s.error?.description ?? null, at: new Date() },
        });
      }
    }
    return id;
  });
  return contactId ? { kind: "message", contactId } : null;
}

/** Processes one webhook body. Throws if any part failed, so the stored event is retried. */
export async function processPayload(p: WzPayload, channelId: string | null): Promise<void> {
  const events: CrmEvent[] = [];
  let firstError: unknown = null;
  const run = async (fn: () => Promise<CrmEvent | null>) => {
    try {
      const e = await fn();
      if (e) events.push(e);
    } catch (err) {
      // Two webhooks racing on the same new contact: the loser simply runs again.
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
        try { const e = await fn(); if (e) events.push(e); return; } catch (again) { err = again; }
      }
      firstError ??= err;
    }
  };
  for (const m of p.messages ?? []) await run(() => handleMessage(m, channelId));
  for (const s of p.statuses ?? []) await run(() => handleStatus(s));
  for (const c of p.channelsUpdates ?? []) {
    if (c.channelId && c.channelId === channelId && c.state) {
      await setSettings({ channelState: c.state });
      events.push({ kind: "settings" });
    }
  }
  for (const e of events) emit(e);
  if (firstError) throw firstError;
}
