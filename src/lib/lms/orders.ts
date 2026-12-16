// Orders: what a client buys, the payments for it, and how they move the client's deal in the funnel.
import type { Prisma } from "@/generated/prisma/client";
import type { PaymentMethod } from "@/generated/prisma/enums";
import { lockContact, logEvent, moveLead, startNewDeal } from "@/lib/crm/leads";
import { normalizePhone } from "@/lib/crm/phone";
import { dayText, dueDayError, type DueCap } from "./due";
import { UserError } from "./errors";
import { MIN_PAYMENT, orderState, parsePrices, type PriceData } from "./pricing";
import { fmtDate, fmtMoney, parseLocal, todayLocal } from "./time";

type Tx = Prisma.TransactionClient;
type Db = Tx | typeof import("@/lib/prisma").prisma;

export const PREPAY_STAGE = "stage_prepay";
const DECIDING_STAGE = "stage_deciding";
const CANCEL_REASON = "reason_prepay_cancel";
const LAUNCH_TASK = "Запустить сертификат на avtomektep.kz";
const DOWNLOAD_TASK = "Скачать сертификат с avtomektep.kz";
/** The manager's reminder on the day the client promised to pay the rest. */
export const PAY_TASK = "Получить доплату";
/** Asked by the worker when a debtor's group is about to start or already runs. */
export const GROUP_DEBT_TASK = "Долг перед началом группы";
const EVERY_DAY = [1, 2, 3, 4, 5, 6, 7];

/** The start of the client's group: an offline course has to be paid by then (while that day is still ahead). */
export async function dueCap(tx: Tx, sale: { studentId: string; theoryFormat: string }): Promise<DueCap | null> {
  if (sale.theoryFormat !== "OFFLINE") return null;
  const m = await tx.groupMembership.findFirst({ where: { studentId: sale.studentId, leftAt: null }, orderBy: { group: { firstLessonAt: "desc" } }, select: { group: { select: { name: true, firstLessonAt: true } } } });
  return m ? { day: todayLocal(m.group.firstLessonAt), group: m.group.name } : null;
}

/**
 * Writes the day the client promised to pay the rest. A first day is just noted; a changed one is a move:
 * it is counted and, when nothing was paid along with it, has to be explained.
 */
async function writeDue(tx: Tx, sale: { id: string; leadId: string | null; studentId: string; theoryFormat: string; dueDay: string | null; branch: { workDays: number[] } | null }, day: string | null, o: { authorId: string; reason?: string | null; withPayment?: boolean }): Promise<void> {
  const today = todayLocal();
  // The same day again is fine while it still stands; a day that has passed must be agreed anew.
  if (day === sale.dueDay && day && day >= today) return;
  const wrong = dueDayError({ day, today, workDays: sale.branch?.workDays ?? EVERY_DAY, cap: await dueCap(tx, sale) });
  if (wrong) throw new UserError(wrong);
  const moved = !!sale.dueDay && sale.dueDay !== day;
  if (moved && !o.withPayment && !o.reason) throw new UserError("Напишите, почему день доплаты переносится — например: «зарплата задержалась»");
  await tx.sale.update({ where: { id: sale.id }, data: { dueDay: day, ...(moved ? { dueMoves: { increment: 1 } } : {}) } });
  if (sale.leadId) {
    const text = moved ? `День доплаты перенесён: ${dayText(sale.dueDay!)} → ${dayText(day!)}${o.reason ? `. Причина: ${o.reason}` : ""}` : `Клиент обещал доплатить до ${dayText(day!)}`;
    await logEvent(tx, sale.leadId, "FIELD", text, o.authorId);
  }
}

/** Sets or moves the promised day of an order that still has a debt. */
export async function setDueDay(tx: Tx, o: { saleId: string; day: string | null; reason?: string | null; authorId: string }): Promise<string | null> {
  await lockSale(tx, o.saleId);
  const sale = await tx.sale.findUnique({ where: { id: o.saleId }, include: { payments: true, branch: { select: { workDays: true } } } });
  if (!sale) throw new UserError("Заказ не найден");
  if (sale.cancelledAt) throw new UserError("Заказ отменён");
  if (orderState(sale).due === 0) throw new UserError("Заказ оплачен полностью — доплачивать нечего");
  if (o.day && o.day === sale.dueDay) throw new UserError("День доплаты тот же — выберите другой");
  await writeDue(tx, sale, o.day, { authorId: o.authorId, reason: o.reason });
  return syncLead(tx, sale.id, o.authorId);
}

/** Keeps the «Получить доплату» task of a deal in step with the debt and its promised day. */
async function syncDueTask(tx: Tx, o: { leadId: string; assigneeId: string | null; due: number; dueDay: string | null }): Promise<void> {
  const open = await tx.leadTask.findFirst({ where: { leadId: o.leadId, doneAt: null, text: { startsWith: PAY_TASK } } });
  if (o.due <= 0) {
    await tx.leadTask.updateMany({ where: { leadId: o.leadId, doneAt: null, OR: [{ text: { startsWith: PAY_TASK } }, { text: { startsWith: GROUP_DEBT_TASK } }] }, data: { doneAt: new Date(), result: "Оплачено полностью" } });
    return;
  }
  if (!o.dueDay) return;
  const text = `${PAY_TASK} ${fmtMoney(o.due)} — клиент обещал до ${dayText(o.dueDay)}`;
  const dueAt = parseLocal(o.dueDay, "10:00");
  if (!open) await tx.leadTask.create({ data: { leadId: o.leadId, text, dueAt, assigneeId: o.assigneeId } });
  else if (open.text !== text || open.dueAt.getTime() !== dueAt.getTime()) await tx.leadTask.update({ where: { id: open.id }, data: { text, dueAt } });
}

/** One writer per order at a time: two managers taking the same payment at once cannot both succeed. */
export function lockSale(tx: Tx, saleId: string) {
  return tx.$queryRaw`SELECT 1 FROM "Sale" WHERE "id" = ${saleId} FOR UPDATE`;
}

/** The branch's current prices: its newest version. */
export async function currentPriceList(db: Db, branchId: string): Promise<{ id: string; data: PriceData; createdAt: Date } | null> {
  const row = await db.priceList.findFirst({ where: { branchId }, orderBy: { createdAt: "desc" } });
  return row ? { id: row.id, data: parsePrices(row.data), createdAt: row.createdAt } : null;
}

/**
 * Finds the deal an order belongs to, so that every sale shows in the funnel:
 * the given deal, else the person's own open deal, else the open deal of their chat, else a new one
 * (a walk-in client gets a contact by phone).
 * A deal is about one person: the chat's owner, or somebody they brought (`Lead.studentId`) — a friend's
 * order goes to the friend's deal, never to the owner's.
 * A student without a phone and without a chat has no deal — the order then lives only in the LMS.
 */
export async function resolveLead(tx: Tx, o: { studentId: string; leadId?: string | null; authorId: string; /** Who looks after a deal created here, when that is not the author. */ keeperId?: string | null; saleId?: string }): Promise<string | null> {
  const student = await tx.student.findUniqueOrThrow({ where: { id: o.studentId }, select: { id: true, name: true, phone: true } });
  const open = { kind: { in: ["INBOX", "OPEN"] as ("INBOX" | "OPEN")[] } };
  const free = async (leadId: string) => {
    const other = await tx.sale.findFirst({ where: { leadId, cancelledAt: null, id: o.saleId ? { not: o.saleId } : undefined }, select: { id: true } });
    if (other) throw new UserError("По открытой сделке этого клиента уже есть заказ — откройте его и измените состав или примите оплату. Если это отдельная покупка, в карточке сделки нажмите «+ Отдельная покупка» и оформите продажу в новой сделке.");
    return leadId;
  };
  let contact: { id: string; name: string; studentId: string | null } | null = null;

  if (o.leadId) {
    const lead = await tx.lead.findUnique({ where: { id: o.leadId }, include: { contact: true, stage: true } });
    if (lead) {
      const person = lead.studentId ?? lead.contact.studentId;
      if (person && person !== student.id) throw new UserError("Эта сделка привязана к другому студенту");
      // Somebody the chat's owner brought: the deal is theirs, the chat is not.
      if (lead.studentId === student.id && lead.contact.studentId !== student.id && (lead.stage.kind === "INBOX" || lead.stage.kind === "OPEN")) return free(lead.id);
      contact = lead.contact;
    }
  }
  if (!contact) {
    const own = await tx.lead.findFirst({ where: { studentId: student.id, stage: open, contact: { NOT: { studentId: student.id } } }, orderBy: { createdAt: "desc" }, select: { id: true } });
    if (own) return free(own.id);
  }
  contact ??= await tx.contact.findUnique({ where: { studentId: student.id } });
  if (!contact) {
    const phone = student.phone ? normalizePhone(student.phone) : null;
    if (!phone) return null;
    await lockContact(tx, `whatsapp:${phone}`);
    contact = await tx.contact.findUnique({ where: { chatType_chatId: { chatType: "whatsapp", chatId: phone } } })
      ?? await tx.contact.create({ data: { name: student.name, phone, chatType: "whatsapp", chatId: phone } });
  }
  if (!contact.studentId) await tx.contact.update({ where: { id: contact.id }, data: { studentId: student.id } });

  // The chat's own deals — not one opened for a friend. A client can have two at once (two unrelated purchases):
  // the order goes to the deal it was started from, otherwise to the one that has no order yet.
  const mineAll = await tx.lead.findMany({
    where: { contactId: contact.id, stage: open, OR: [{ studentId: null }, { studentId: student.id }] }, orderBy: { createdAt: "desc" },
    select: { id: true, sales: { where: { cancelledAt: null }, select: { id: true } } },
  });
  const mine = mineAll.find((l) => l.id === o.leadId) ?? mineAll.find((l) => l.sales.length === 0) ?? mineAll[0];
  if (mine) return free(mine.id);

  // A deal marked won before any order existed (brought over from amoCRM, where a prepayment counted as a sale):
  // the order belongs to that deal, and the money then says where it stands. A won deal that already has
  // an order is a finished sale — the next order starts a new deal.
  const person = { OR: [{ studentId: null }, { studentId: student.id }] };
  const wonWithoutOrder = { ...person, contactId: contact.id, stage: { kind: "WON" as const }, sales: { none: { cancelledAt: null } } };
  const asked = o.leadId ? await tx.lead.findFirst({ where: { ...wonWithoutOrder, id: o.leadId }, select: { id: true } }) : null;
  if (asked) return asked.id;
  const latest = await tx.lead.findFirst({ where: { ...person, contactId: contact.id }, orderBy: { createdAt: "desc" }, select: { id: true } });
  const reuse = latest ? await tx.lead.findFirst({ where: { ...wonWithoutOrder, id: latest.id }, select: { id: true } }) : null;
  if (reuse) return reuse.id;

  const lead = await startNewDeal(tx, contact, { authorId: o.authorId, responsibleId: o.keeperId, why: "Сделка создана при оформлении продажи" });
  return free(lead.id);
}

/** Puts the deal where the money says: part paid → «Предоплата», paid in full → won, nothing paid → back to deciding. */
export async function syncLead(tx: Tx, saleId: string, authorId: string | null): Promise<string | null> {
  const sale = await tx.sale.findUnique({ where: { id: saleId }, include: { payments: true, lead: { include: { stage: true } } } });
  if (!sale) return null;
  const { status, due } = orderState(sale);
  // Nothing left to pay: the promised day has done its job.
  if (sale.dueDay && !sale.cancelledAt && due === 0) await tx.sale.update({ where: { id: sale.id }, data: { dueDay: null } });
  if (!sale.lead || sale.cancelledAt) return sale.leadId ?? null;
  const lead = sale.lead;
  await syncDueTask(tx, { leadId: lead.id, assigneeId: lead.responsibleId ?? authorId, due, dueDay: due === 0 ? null : sale.dueDay });
  if (lead.budget !== sale.amount) await tx.lead.update({ where: { id: lead.id }, data: { budget: sale.amount } });

  let target: string | null = null;
  if (status === "PAID") target = (await tx.leadStage.findFirst({ where: { kind: "WON" } }))?.id ?? null;
  else if (status === "PREPAID") target = (await tx.leadStage.findUnique({ where: { id: PREPAY_STAGE } }))?.id ?? null;
  else if (lead.stageId === PREPAY_STAGE || lead.stage.kind === "WON") {
    target = ((await tx.leadStage.findUnique({ where: { id: DECIDING_STAGE } })) ?? (await tx.leadStage.findFirst({ where: { kind: "OPEN" }, orderBy: { position: "asc" } })))?.id ?? null;
  }
  if (target && target !== lead.stageId) await moveLead(tx, { leadId: lead.id, stageId: target, authorId });

  // Paid in full with theory: the certificate has to be launched — before the group starts for offline, right away for online.
  if (status === "PAID" && sale.theoryFormat !== "NONE" && !sale.certLaunchedAt) {
    const has = await tx.leadTask.count({ where: { leadId: lead.id, doneAt: null, text: { startsWith: LAUNCH_TASK } } });
    if (!has) {
      const group = sale.theoryFormat === "OFFLINE"
        ? (await tx.groupMembership.findFirst({ where: { studentId: sale.studentId, leftAt: null }, select: { group: { select: { firstLessonAt: true } } } }))?.group
        : null;
      const tomorrow = new Date(Date.now() + 86_400_000);
      const dueAt = group && group.firstLessonAt > tomorrow ? group.firstLessonAt : tomorrow;
      await tx.leadTask.create({ data: { leadId: lead.id, text: `${LAUNCH_TASK} — оплачено полностью`, dueAt, assigneeId: lead.responsibleId ?? authorId } });
    }
  }
  return lead.id;
}

export async function recordPayment(tx: Tx, o: { saleId: string; amount: number; method: PaymentMethod; note?: string | null; authorId: string; /** When the money was really paid, for payments entered afterwards. */ at?: Date | null; /** When a debt remains: the day the client promised to pay the rest. */ dueDay?: string | null }) {
  await lockSale(tx, o.saleId);
  const sale = await tx.sale.findUnique({ where: { id: o.saleId }, include: { payments: true, branch: { select: { workDays: true } } } });
  if (!sale) throw new UserError("Заказ не найден");
  if (sale.cancelledAt) throw new UserError("Заказ отменён — оплату принять нельзя");
  const { due } = orderState(sale);
  if (due === 0) throw new UserError("Заказ уже оплачен полностью");
  if (o.amount > due) throw new UserError(`Сумма больше остатка: осталось оплатить ${fmtMoney(due)}`);
  if (o.amount < Math.min(MIN_PAYMENT, due)) throw new UserError(`Минимальная оплата — ${fmtMoney(Math.min(MIN_PAYMENT, due))}`);
  await tx.payment.create({ data: { saleId: sale.id, amount: o.amount, method: o.method, note: o.note ?? null, authorId: o.authorId, ...(o.at ? { createdAt: o.at } : {}) } });
  const left = due - o.amount;
  // A part payment always leaves an agreed day behind it: the manager asks the client when the rest will come.
  if (left > 0) await writeDue(tx, sale, o.dueDay ?? sale.dueDay, { authorId: o.authorId, withPayment: true });
  if (sale.leadId) {
    const when = o.at ? ` (оплачено ${fmtDate(o.at)}, внесено в систему позже)` : "";
    await logEvent(tx, sale.leadId, "FIELD", (left > 0 ? `Принята предоплата ${fmtMoney(o.amount)}, осталось ${fmtMoney(left)}` : `Принята оплата ${fmtMoney(o.amount)} — заказ оплачен полностью`) + when, o.authorId);
  }
  return syncLead(tx, sale.id, o.authorId);
}

/** A payment entered by mistake: kept in the history, no longer counted. */
export async function cancelPayment(tx: Tx, paymentId: string, authorId: string) {
  const found = await tx.payment.findUnique({ where: { id: paymentId }, select: { saleId: true } });
  if (found) await lockSale(tx, found.saleId);
  const p = await tx.payment.findUnique({ where: { id: paymentId }, include: { sale: true } });
  if (!p || p.cancelledAt) throw new UserError("Платёж не найден или уже отменён");
  if (p.sale.cancelledAt) throw new UserError("Заказ отменён");
  await tx.payment.update({ where: { id: p.id }, data: { cancelledAt: new Date() } });
  if (p.sale.leadId) await logEvent(tx, p.sale.leadId, "FIELD", `Платёж ${fmtMoney(p.amount)} отменён как ошибочный`, authorId);
  return syncLead(tx, p.saleId, authorId);
}

/**
 * The client backs out: the order stops counting, the seat in the group is freed,
 * the refund (if any) is written down and the deal is closed as lost.
 */
export async function cancelOrder(tx: Tx, o: { saleId: string; refund: number; reason: string; authorId: string }) {
  await lockSale(tx, o.saleId);
  const sale = await tx.sale.findUnique({ where: { id: o.saleId }, include: { payments: true } });
  if (!sale) throw new UserError("Заказ не найден");
  if (sale.cancelledAt) throw new UserError("Заказ уже отменён");
  const { paid } = orderState(sale);
  if (o.refund > Math.max(0, paid)) throw new UserError(`Вернуть можно не больше внесённого: ${fmtMoney(Math.max(0, paid))}`);
  const now = new Date();
  await tx.sale.update({ where: { id: sale.id }, data: { cancelledAt: now, cancelReason: o.reason } });
  if (o.refund > 0) await tx.payment.create({ data: { saleId: sale.id, amount: -o.refund, method: "OTHER", note: "Возврат при отмене заказа", authorId: o.authorId } });

  // No other order with offline theory left: the student gives up the seat and the future lessons.
  if (sale.theoryFormat === "OFFLINE" && !(await tx.sale.count({ where: { studentId: sale.studentId, cancelledAt: null, theoryFormat: "OFFLINE" } }))) {
    const m = await tx.groupMembership.findFirst({ where: { studentId: sale.studentId, leftAt: null } });
    if (m) {
      await tx.groupMembership.update({ where: { id: m.id }, data: { leftAt: now } });
      await tx.attendance.deleteMany({ where: { studentId: sale.studentId, lesson: { groupId: m.groupId, startsAt: { gt: now } } } });
    }
  }
  if (!sale.leadId) return null;
  await tx.leadTask.updateMany({ where: { leadId: sale.leadId, doneAt: null, OR: [{ text: { startsWith: LAUNCH_TASK } }, { text: { startsWith: DOWNLOAD_TASK } }, { text: { startsWith: PAY_TASK } }, { text: { startsWith: GROUP_DEBT_TASK } }] }, data: { doneAt: now, result: "Заказ отменён" } });
  await logEvent(tx, sale.leadId, "FIELD", `Заказ отменён: ${o.reason}. Внесено ${fmtMoney(paid)}, возвращено ${fmtMoney(o.refund)}`, o.authorId);
  const lead = await tx.lead.findUnique({ where: { id: sale.leadId }, include: { stage: true } });
  const lost = await tx.leadStage.findFirst({ where: { kind: "LOST" } });
  const reason = (await tx.lossReason.findUnique({ where: { id: CANCEL_REASON } })) ?? (await tx.lossReason.findFirst({ where: { archived: false }, orderBy: { position: "asc" } }));
  if (lead && lost && reason && lead.stage.kind !== "LOST") await moveLead(tx, { leadId: lead.id, stageId: lost.id, lossReasonId: reason.id, authorId: o.authorId });
  return sale.leadId;
}

/** The manager has started (and paid for) the certificate at avtomektep.kz: the countdown begins now. */
export async function launchCert(tx: Tx, saleId: string, authorId: string) {
  await lockSale(tx, saleId);
  const sale = await tx.sale.findUnique({ where: { id: saleId }, include: { payments: true, branch: { select: { certDays: true } }, lead: { select: { id: true, responsibleId: true } } } });
  if (!sale || sale.cancelledAt) throw new UserError("Заказ не найден или отменён");
  if (sale.theoryFormat === "NONE") throw new UserError("В заказе нет теории — сертификат не нужен");
  if (sale.certLaunchedAt) throw new UserError("Сертификат уже запущен");
  if (orderState(sale).status !== "PAID") throw new UserError("Сертификат запускают только после полной оплаты");
  const now = new Date();
  const days = sale.branch?.certDays ?? 75;
  await tx.sale.update({ where: { id: sale.id }, data: { certLaunchedAt: now } });
  if (!sale.lead) return null;
  await tx.leadTask.updateMany({ where: { leadId: sale.lead.id, doneAt: null, text: { startsWith: LAUNCH_TASK } }, data: { doneAt: now, result: "Запущен" } });
  await tx.leadTask.create({ data: { leadId: sale.lead.id, text: DOWNLOAD_TASK, dueAt: new Date(now.getTime() + days * 86_400_000), assigneeId: sale.lead.responsibleId ?? authorId } });
  await logEvent(tx, sale.lead.id, "FIELD", `Сертификат запущен на avtomektep.kz, будет готов через ${days} дн.`, authorId);
  return sale.lead.id;
}

export async function receiveCert(tx: Tx, saleId: string, authorId: string) {
  await lockSale(tx, saleId);
  const sale = await tx.sale.findUnique({ where: { id: saleId } });
  if (!sale || sale.cancelledAt) throw new UserError("Заказ не найден или отменён");
  if (!sale.certLaunchedAt) throw new UserError("Сначала запустите сертификат");
  if (sale.certReceivedAt) throw new UserError("Сертификат уже отмечен полученным");
  const now = new Date();
  await tx.sale.update({ where: { id: sale.id }, data: { certReceivedAt: now } });
  if (!sale.leadId) return null;
  await tx.leadTask.updateMany({ where: { leadId: sale.leadId, doneAt: null, text: { startsWith: DOWNLOAD_TASK } }, data: { doneAt: now, result: "Получен" } });
  await logEvent(tx, sale.leadId, "FIELD", "Сертификат автошколы получен", authorId);
  return sale.leadId;
}

/** Does the deal have an order with money on it? Then its stage is set by the payments, not by hand. */
export async function paidOrderOf(tx: Tx, leadId: string) {
  const sales = await tx.sale.findMany({ where: { leadId, cancelledAt: null }, include: { payments: true } });
  return sales.find((s) => orderState(s).paid > 0) ?? null;
}
