import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import type { BoardDTO, ChatRowDTO, LeadCardDTO, LeadFullDTO, MessageDTO, MsgStatus, TaskRowDTO } from "./dto";
import { normalizePhone } from "./phone";
import { getSettings } from "./settings";
import { dueLabel, dueState } from "@/lib/lms/due";
import { certState, contentsText, orderState } from "@/lib/lms/pricing";
import { todayLocal } from "@/lib/lms/time";
import { leadTrials } from "@/lib/lms/trials";
import { studyOf } from "@/lib/lms/group-pool";

export const PAGE_LEADS = 30;
export const PAGE_MESSAGES = 60;
export const PAGE_CHATS = 40;

const cardInclude = {
  contact: { select: { id: true, name: true, phone: true, unread: true, lastMessageText: true, lastMessageAt: true, lastMessageOut: true, lastMessageStatus: true } },
  responsible: { select: { name: true, email: true } },
  tasks: { where: { doneAt: null }, orderBy: { dueAt: "asc" }, take: 1, select: { dueAt: true } },
} satisfies Prisma.LeadInclude;

type CardRow = Prisma.LeadGetPayload<{ include: typeof cardInclude }>;

export function toCard(l: CardRow): LeadCardDTO {
  return {
    id: l.id, number: l.number, name: l.name, budget: l.budget, stageId: l.stageId, activityAt: l.activityAt.toISOString(),
    responsibleName: l.responsible ? (l.responsible.name ?? l.responsible.email) : null,
    tags: l.tags,
    nextTaskAt: l.tasks[0]?.dueAt.toISOString() ?? null,
    contact: {
      id: l.contact.id, name: l.contact.name, phone: l.contact.phone, unread: l.contact.unread,
      lastMessageText: l.contact.lastMessageText, lastMessageAt: l.contact.lastMessageAt?.toISOString() ?? null,
      lastMessageOut: l.contact.lastMessageOut, lastMessageStatus: l.contact.lastMessageStatus as MsgStatus | null,
    },
  };
}

/** Adds the trial patch and the group patch to a page of cards (one round of queries for all of them). */
export async function withTrials(cards: LeadCardDTO[]): Promise<LeadCardDTO[]> {
  const ids = cards.map((c) => c.id);
  const [trials, study] = await Promise.all([leadTrials(ids), studyOf(ids)]);
  return cards.map((c) => {
    const t = trials.get(c.id);
    const s = study.get(c.id);
    return t || s ? { ...c, ...(t ? { trial: { state: t.state, startsAt: t.startsAt, reschedules: t.reschedules, noShowReason: t.noShowReason } } : {}), ...(s ? { study: s } : {}) } : c;
  });
}

/** Search across deal name, client name, phone and deal number. */
export function leadSearch(q: string): Prisma.LeadWhereInput {
  const term = q.trim();
  if (!term) return {};
  const digits = term.replace(/\D/g, "");
  const phone = normalizePhone(term);
  const or: Prisma.LeadWhereInput[] = [
    { name: { contains: term, mode: "insensitive" } },
    { contact: { name: { contains: term, mode: "insensitive" } } },
    { tags: { has: term } },
  ];
  if (digits.length >= 3) or.push({ contact: { chatId: { contains: phone && digits.length >= 10 ? phone : digits } } });
  if (/^#?\d{1,7}$/.test(term)) or.push({ number: Number(term.replace("#", "")) });
  return { OR: or };
}

export function stageLeads(stageId: string, q: string, skip = 0) {
  return prisma.lead.findMany({
    where: { stageId, ...leadSearch(q) },
    orderBy: [{ activityAt: "desc" }, { id: "desc" }],
    skip,
    take: PAGE_LEADS + 1,
    include: cardInclude,
  });
}

/** Closed deals whose client has written again and is still waiting: shown on top of «Неразобранное». */
async function returnedCards(q: string): Promise<LeadCardDTO[]> {
  const rows = await prisma.lead.findMany({
    where: { AND: [{ contact: { attentionAt: { not: null } } }, leadSearch(q)] },
    orderBy: { createdAt: "desc" },
    take: 300,
    include: { ...cardInclude, stage: { select: { kind: true, name: true } }, contact: { select: { ...cardInclude.contact.select, attentionAt: true } } },
  });
  const latest = new Map<string, (typeof rows)[number]>();
  for (const r of rows) if (!latest.has(r.contactId)) latest.set(r.contactId, r);
  return [...latest.values()]
    .filter((r) => r.stage.kind === "WON" || r.stage.kind === "LOST")
    .sort((a, b) => b.contact.attentionAt!.getTime() - a.contact.attentionAt!.getTime())
    .map((r) => ({ ...toCard(r), returned: { kind: r.stage.kind as "WON" | "LOST", stageName: r.stage.name } }));
}

export async function getBoard(q: string, me: { id: string; name: string }): Promise<BoardDTO> {
  const where = leadSearch(q);
  const [stages, totals, reasons, users] = await Promise.all([
    prisma.leadStage.findMany({ orderBy: { position: "asc" } }),
    prisma.lead.groupBy({ by: ["stageId"], where, _count: { _all: true }, _sum: { budget: true } }),
    prisma.lossReason.findMany({ where: { archived: false }, orderBy: { position: "asc" }, select: { id: true, name: true } }),
    prisma.user.findMany({ where: { role: { in: ["ADMIN", "BRANCH_MANAGER", "SALES"] } }, orderBy: { name: "asc" }, select: { id: true, name: true, email: true } }),
  ]);
  const [lists, returned] = await Promise.all([Promise.all(stages.map((s) => stageLeads(s.id, q))), returnedCards(q)]);
  const byStage = new Map(totals.map((t) => [t.stageId, t]));
  const extra = (kind: string) => (kind === "INBOX" ? returned : []);
  const cards = await Promise.all(lists.map((l) => withTrials(l.slice(0, PAGE_LEADS).map(toCard))));
  return {
    stages: stages.map((s, i) => ({
      id: s.id, name: s.name, color: s.color, kind: s.kind, position: s.position,
      count: (byStage.get(s.id)?._count._all ?? 0) + extra(s.kind).length,
      sum: byStage.get(s.id)?._sum.budget ?? 0,
      leads: [...extra(s.kind), ...cards[i]],
      hasMore: lists[i].length > PAGE_LEADS,
    })),
    reasons,
    users: users.map((u) => ({ id: u.id, name: u.name ?? u.email ?? "—" })),
    me,
  };
}

type MsgRow = Prisma.MessageGetPayload<{ include: { author: { select: { name: true } } } }>;

export function toMessage(m: MsgRow): MessageDTO {
  return {
    id: m.id, out: m.out, type: m.type, text: m.isDeleted ? null : m.text, fileName: m.fileName,
    hasFile: !m.isDeleted && !!(m.contentUri || m.mediaPath),
    status: m.status as MsgStatus, errorText: m.errorText,
    authorName: m.out ? (m.author?.name ?? m.authorName ?? null) : null,
    sentAt: m.sentAt.toISOString(), isEdited: m.isEdited, isDeleted: m.isDeleted,
  };
}

/** A page of a chat, oldest first; `before` pages back in time. */
export async function getMessages(contactId: string, before?: string | null): Promise<{ messages: MessageDTO[]; hasMore: boolean }> {
  const rows = await prisma.message.findMany({
    where: { contactId, ...(before ? { sentAt: { lt: new Date(before) } } : {}) },
    orderBy: [{ sentAt: "desc" }, { createdAt: "desc" }],
    take: PAGE_MESSAGES + 1,
    include: { author: { select: { name: true } } },
  });
  return { messages: rows.slice(0, PAGE_MESSAGES).reverse().map(toMessage), hasMore: rows.length > PAGE_MESSAGES };
}

export async function getLead(id: string): Promise<LeadFullDTO | null> {
  const lead = await prisma.lead.findUnique({
    where: { id },
    include: {
      contact: true,
      student: { select: { id: true, name: true } },
      events: { orderBy: { createdAt: "asc" }, include: { author: { select: { name: true } } } },
      tasks: { orderBy: [{ doneAt: { sort: "desc", nulls: "first" } }, { dueAt: "asc" }], include: { assignee: { select: { name: true } } } },
    },
  });
  if (!lead) return null;
  const [page, others, settings, sales, trials] = await Promise.all([
    getMessages(lead.contactId),
    prisma.lead.findMany({ where: { contactId: lead.contactId, id: { not: id } }, orderBy: { createdAt: "desc" }, include: { stage: true, sales: { where: { cancelledAt: null }, select: { id: true } } } }),
    getSettings(),
    prisma.sale.findMany({ where: { leadId: id }, orderBy: { createdAt: "desc" }, include: { payments: true, branch: { select: { certDays: true } } } }),
    leadTrials([id]),
  ]);
  const other = !!lead.studentId && lead.studentId !== lead.contact.studentId;
  const sale = sales.find((s) => !s.cancelledAt) ?? sales[0] ?? null;
  const state = sale ? orderState(sale) : null;
  const cert = sale && state ? certState(sale, state.status, sale.branch?.certDays ?? 75) : null;
  const debt = sale && state && state.status !== "CANCELLED" ? { due: state.due, dueDay: sale.dueDay } : { due: 0, dueDay: null };
  const today = todayLocal();
  return {
    order: sale && state && cert ? {
      id: sale.id, packageName: sale.packageName, contents: contentsText(sale), amount: sale.amount, paid: state.paid, due: state.status === "CANCELLED" ? 0 : state.due,
      status: state.status, discountPct: sale.discountPct,
      dueText: state.paid > 0 || sale.dueDay ? dueLabel(debt, today) : "", dueUrgent: ["OVERDUE", "TODAY"].includes(dueState(debt, today).state), cert: { status: cert.status, daysLeft: cert.daysLeft },
    } : null,
    lead: {
      id: lead.id, number: lead.number, name: lead.name, budget: lead.budget, tags: lead.tags, stageId: lead.stageId,
      responsibleId: lead.responsibleId, lossReasonId: lead.lossReasonId, closedAt: lead.closedAt?.toISOString() ?? null, createdAt: lead.createdAt.toISOString(),
    },
    contact: {
      id: lead.contact.id, name: lead.contact.name, phone: lead.contact.phone, chatType: lead.contact.chatType,
      lastInboundAt: lead.contact.lastInboundAt?.toISOString() ?? null, studentId: lead.contact.studentId, unread: lead.contact.unread, attention: lead.contact.attentionAt != null,
    },
    person: { studentId: lead.studentId ?? lead.contact.studentId, name: other ? (lead.student?.name ?? lead.name) : lead.contact.name, other },
    trial: trials.get(id) ?? null,
    events: lead.events.map((e) => ({ id: e.id, kind: e.kind, text: e.text, authorName: e.author?.name ?? null, createdAt: e.createdAt.toISOString() })),
    tasks: lead.tasks.map((t) => ({ id: t.id, text: t.text, dueAt: t.dueAt.toISOString(), doneAt: t.doneAt?.toISOString() ?? null, result: t.result, assigneeName: t.assignee?.name ?? null })),
    messages: page.messages,
    hasMoreMessages: page.hasMore,
    otherLeads: others.map((o) => ({ id: o.id, number: o.number, name: o.name, stageName: o.stage.name, closed: o.closedAt != null })),
    canRenew: lead.closedAt != null && others.every((o) => o.closedAt != null),
    canAddDeal: lead.closedAt == null && !other && !!sale && !sale.cancelledAt
      && others.every((o) => o.closedAt != null || o.sales.length > 0 || (!!o.studentId && o.studentId !== lead.contact.studentId)),
    connected: !!(settings.apiKey && settings.channelId),
  };
}

/** Chat list, newest conversation first. With `q`: by name, phone, or text inside messages. */
export async function getChats(q: string, skip = 0, unreadOnly = false): Promise<{ chats: ChatRowDTO[]; hasMore: boolean }> {
  const term = q.trim();
  const snippets = new Map<string, string>();
  let where: Prisma.ContactWhereInput = unreadOnly ? { unread: { gt: 0 } } : {};
  if (term) {
    const digits = term.replace(/\D/g, "");
    const or: Prisma.ContactWhereInput[] = [{ name: { contains: term, mode: "insensitive" } }];
    if (digits.length >= 3) or.push({ chatId: { contains: normalizePhone(term) && digits.length >= 10 ? normalizePhone(term)! : digits } });
    if (term.length >= 3) {
      const hits = await prisma.message.findMany({
        where: { text: { contains: term, mode: "insensitive" }, isDeleted: false },
        orderBy: { sentAt: "desc" },
        take: 200,
        select: { contactId: true, text: true },
      });
      for (const h of hits) if (!snippets.has(h.contactId)) snippets.set(h.contactId, excerpt(h.text ?? "", term));
      if (snippets.size) or.push({ id: { in: [...snippets.keys()] } });
    }
    where = { AND: [where, { OR: or }] };
  }
  const rows = await prisma.contact.findMany({
    where,
    orderBy: [{ lastMessageAt: { sort: "desc", nulls: "last" } }, { id: "desc" }],
    skip,
    take: PAGE_CHATS + 1,
    include: { leads: { orderBy: { createdAt: "desc" }, take: 5, select: { id: true, closedAt: true, stage: { select: { name: true, color: true } } } } },
  });
  return {
    hasMore: rows.length > PAGE_CHATS,
    chats: rows.slice(0, PAGE_CHATS).map((c) => {
      const lead = c.leads.find((l) => !l.closedAt) ?? c.leads[0] ?? null;
      return {
        contactId: c.id, name: c.name, phone: c.phone, unread: c.unread, lastMessageText: c.lastMessageText,
        lastMessageAt: c.lastMessageAt?.toISOString() ?? null, lastMessageOut: c.lastMessageOut, lastMessageStatus: c.lastMessageStatus as MsgStatus | null,
        leadId: lead?.id ?? null, stageName: lead?.stage.name ?? null, stageColor: lead?.stage.color ?? null,
        snippet: snippets.get(c.id) ?? null,
      };
    }),
  };
}

function excerpt(text: string, term: string): string {
  const flat = text.replace(/\s+/g, " ");
  const i = flat.toLowerCase().indexOf(term.toLowerCase());
  const from = Math.max(0, i - 30);
  return (from > 0 ? "…" : "") + flat.slice(from, from + 110);
}

export const MAX_TASKS = 1000;

/** Unfinished follow-ups on every deal, soonest first. */
export async function getOpenTasks(): Promise<TaskRowDTO[]> {
  const rows = await prisma.leadTask.findMany({
    where: { doneAt: null },
    orderBy: [{ dueAt: "asc" }, { id: "asc" }],
    take: MAX_TASKS,
    include: {
      assignee: { select: { name: true, email: true } },
      lead: { select: { id: true, number: true, name: true, contact: { select: { name: true } }, stage: { select: { name: true, color: true } } } },
    },
  });
  return rows.map((t) => ({
    id: t.id, text: t.text, dueAt: t.dueAt.toISOString(),
    assigneeId: t.assigneeId, assigneeName: t.assignee ? (t.assignee.name ?? t.assignee.email) : null,
    leadId: t.lead.id, leadNumber: t.lead.number, leadName: t.lead.name, contactName: t.lead.contact.name,
    stageName: t.lead.stage.name, stageColor: t.lead.stage.color,
  }));
}
