"use server";

import { redirect } from "next/navigation";
import { refresh } from "next/cache";
import { prisma } from "@/lib/prisma";
import { AccessError, canSellFor, requireRole, type Viewer } from "@/lib/lms/access";
import { emit } from "@/lib/crm/bus";
import { cancelOrder, cancelPayment, currentPriceList, launchCert, lockSale, receiveCert, recordPayment, resolveLead, setDueDay, syncLead } from "@/lib/lms/orders";
import { branchRule, isDrivingPackage, MIN_PAYMENT, orderState, parsePrices, priceOrder, type OrderInput, type PriceData } from "@/lib/lms/pricing";
import { THEORY_COURSE_MIN } from "@/lib/lms/schedule";
import { dealKeeper, NO_SELLER, pickSeller, SELLER_ROLES } from "@/lib/lms/seller";
import { scheduleTx } from "@/lib/lms/booking";
import { placeInGroup } from "@/lib/lms/group-place";
import { heldByPurchaseTx } from "@/lib/lms/trials";
import { fmtDate, fmtMoney, parseLocal, todayLocal } from "@/lib/lms/time";
import { bool, date, formAction, int, opt, req, str, UserError } from "./util";

const METHODS = ["KASPI", "KASPI_RED", "CASH", "CARD", "LEGAL_ENTITY", "OTHER"] as const;
const method = (fd: FormData) => METHODS.find((m) => m === str(fd, "payMethod")) ?? "KASPI";
const pick = <T extends string>(list: readonly T[], v: string): T | null => list.find((x) => x === v) ?? null;

function orderInput(fd: FormData): OrderInput {
  return {
    packageId: opt(fd, "packageId"),
    theory: bool(fd, "theory"),
    autodromHours: int(fd, "autodromHours", { label: "Часы автодрома" }),
    cityHours: int(fd, "cityHours", { label: "Часы по городу" }),
    ownCarHours: int(fd, "ownCarHours", { label: "Часы на своей машине" }),
    pdd: bool(fd, "pdd"),
    med073: bool(fd, "med073"),
    discountPct: int(fd, "discountPct", { label: "Скидка" }),
  };
}

/** Prices the form with the given price version and turns it into Sale columns. */
function orderData(fd: FormData, prices: PriceData, branch: { online: boolean; autodrom: boolean; maxDiscountPct: number }, hasAutodrom: boolean) {
  const input = orderInput(fd);
  if (input.packageId && !prices.packages.some((p) => p.id === input.packageId)) throw new UserError("Такого пакета нет в прайсе этого филиала");
  if (input.discountPct > branch.maxDiscountPct) throw new UserError(`Скидка не может быть больше ${branch.maxDiscountPct}% — это предел филиала`);
  const discountReason = opt(fd, "discountReason");
  if (input.discountPct > 0 && !discountReason) throw new UserError("Укажите причину скидки");
  const price = priceOrder(prices, input);
  if (price.listPrice === 0) throw new UserError("Заказ пустой — выберите пакет или добавьте хотя бы одну позицию");
  const wrong = branchRule(branch, price, hasAutodrom);
  if (wrong) throw new UserError(wrong);
  const drives = price.autodromHours + price.cityHours > 0;
  return {
    packageId: price.packageName ? input.packageId : null,
    packageName: price.packageName,
    theoryFormat: price.theory ? (branch.online ? "ONLINE" : "OFFLINE") : "NONE",
    // Offline theory is one 12-hour course in a group; online theory has no classes to attend.
    theoryMinutes: price.theory && !branch.online ? THEORY_COURSE_MIN : 0,
    drivingClasses: price.autodromHours,
    cityHours: price.cityHours,
    ownCarHours: price.ownCarHours,
    transmission: drives ? pick(["AUTO", "MANUAL"] as const, str(fd, "transmission")) : null,
    instructorPref: (drives ? pick(["ANY", "FEMALE", "MALE"] as const, str(fd, "instructorPref")) : null) ?? "ANY",
    pddSubscription: price.pdd,
    spravka: price.med073,
    listPrice: price.listPrice,
    discountPct: input.discountPct,
    discountReason: input.discountPct > 0 ? discountReason : null,
    amount: price.total,
    manualPrice: false,
    note: opt(fd, "note"),
  } as const;
}

/** Hand-priced orders and payments dated in the past are for those who answer for the branch, not for every seller. */
const canBackfill = (v: Viewer) => v.role === "ADMIN" || v.role === "BRANCH_MANAGER";

/**
 * An order priced by hand: a purchase made on older prices that the system no longer has.
 * The contents are entered as they were sold, the total as it was agreed; no price version or discount applies.
 */
function manualData(fd: FormData, branch: { online: boolean; autodrom: boolean }, hasAutodrom: boolean) {
  const theory = bool(fd, "theory"), pdd = bool(fd, "pdd"), med073 = bool(fd, "med073");
  const autodromHours = int(fd, "autodromHours", { label: "Часы автодрома" });
  const cityHours = int(fd, "cityHours", { label: "Часы по городу" });
  const ownCarHours = int(fd, "ownCarHours", { label: "Часы на своей машине" });
  if (!theory && !pdd && !med073 && autodromHours + cityHours + ownCarHours === 0) throw new UserError("Заказ пустой — отметьте, что купил клиент");
  const wrong = branchRule(branch, { theory, autodromHours, cityHours, ownCarHours }, hasAutodrom);
  if (wrong) throw new UserError(wrong);
  const amount = int(fd, "manualAmount", { min: 1, label: "Сумма заказа" });
  if (amount > 100_000_000) throw new UserError("«Сумма заказа»: слишком большое число");
  const note = opt(fd, "note");
  if (!note) throw new UserError("Напишите в комментарии, почему цена своя — например: «купили 20 ноября по прайсу того времени»");
  const drives = autodromHours + cityHours > 0;
  return {
    packageId: null,
    packageName: opt(fd, "manualPackageName"),
    theoryFormat: theory ? (branch.online ? "ONLINE" : "OFFLINE") : "NONE",
    theoryMinutes: theory && !branch.online ? THEORY_COURSE_MIN : 0,
    drivingClasses: autodromHours,
    cityHours,
    ownCarHours,
    transmission: drives ? pick(["AUTO", "MANUAL"] as const, str(fd, "transmission")) : null,
    instructorPref: (drives ? pick(["ANY", "FEMALE", "MALE"] as const, str(fd, "instructorPref")) : null) ?? "ANY",
    pddSubscription: pdd,
    spravka: med073,
    listPrice: amount,
    discountPct: 0,
    discountReason: null,
    amount,
    manualPrice: true,
    note,
  } as const;
}

/** The day the money was really paid, for payments entered afterwards. Null = now. */
function paidOn(fd: FormData, viewer: Viewer): Date | null {
  const day = opt(fd, "paidOn");
  const today = todayLocal();
  if (!day || day === today) return null;
  if (!canBackfill(viewer)) throw new UserError("Оплату задним числом вносит администратор или менеджер филиала");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || day < "2020-01-01") throw new UserError("«Дата оплаты»: неверная дата");
  if (day > today) throw new UserError("Дата оплаты не может быть в будущем");
  return parseLocal(day, "12:00");
}

function assertSells(viewer: Viewer, branch: { id: string; online: boolean; autodrom: boolean }) {
  if (!canSellFor(viewer, branch)) throw new AccessError("Это не ваш филиал");
}

/** Is there an autodrom branch? Then driving without theory is its business, not a school's. */
const autodromExists = async (db: { branch: { count: typeof prisma.branch.count } }) => (await db.branch.count({ where: { autodrom: true } })) > 0;

async function pickBranch(viewer: Viewer, fd: FormData) {
  const branchId = opt(fd, "branchId") ?? (viewer.role === "BRANCH_MANAGER" ? viewer.branchId : null);
  if (!branchId) throw new UserError("Выберите филиал — от него зависит прайс");
  const branch = await prisma.branch.findUniqueOrThrow({ where: { id: branchId } });
  assertSells(viewer, branch);
  return branch;
}

/** A new order: for a client from a deal, an existing student, or someone who just walked in. The first payment can be taken at once. */
export const createOrder = formAction(async (fd) => {
  const viewer = await requireRole("ADMIN", "BRANCH_MANAGER", "SALES");
  const branch = await pickBranch(viewer, fd);
  const manual = bool(fd, "manualPrice");
  if (manual && !canBackfill(viewer)) throw new UserError("Заказ со своей ценой оформляет администратор или менеджер филиала");
  const list = manual ? null : await currentPriceList(prisma, branch.id);
  if (!manual && !list) throw new UserError(`У филиала «${branch.name}» ещё нет прайса — его заполняет администратор на странице филиала`);
  const hasAutodrom = await autodromExists(prisma);
  const data = manual ? manualData(fd, branch, hasAutodrom) : orderData(fd, list!.data, branch, hasAutodrom);
  const at = paidOn(fd, viewer);
  const pay = int(fd, "payAmount", { label: "Оплата сейчас" });
  if (pay > data.amount) throw new UserError(`Оплата больше суммы заказа (${fmtMoney(data.amount)})`);
  if (pay > 0 && pay < Math.min(MIN_PAYMENT, data.amount)) throw new UserError(`Минимальная предоплата — ${fmtMoney(MIN_PAYMENT)}`);
  // A debt is left: the manager asks the client when the rest will come. With no money taken yet the day is optional.
  const dueDay = pay < data.amount ? opt(fd, "dueDay") : null;
  if (pay > 0 && pay < data.amount && !dueDay) throw new UserError("Предоплата: укажите, до какого дня клиент доплатит остаток — спросите его");
  // Who sold (earns the share) and who looks after the deal are two different people — see lib/lms/seller.
  const [sellers, branchManagers] = await Promise.all([
    prisma.user.findMany({ where: { role: { in: [...SELLER_ROLES] } }, select: { id: true } }),
    prisma.user.findMany({ where: { role: "BRANCH_MANAGER", branchId: branch.id }, select: { id: true }, orderBy: { createdAt: "asc" } }),
  ]);
  const picked = pickSeller(viewer, opt(fd, "managerId"), sellers.map((u) => u.id));
  if ("error" in picked) throw new UserError(picked.error);
  const managerId = picked.sellerId;
  const keeperId = dealKeeper({ sellerId: managerId, keeperId: branch.keeperId, branchManagers: branchManagers.map((u) => u.id), authorId: viewer.id });

  const { saleId, leadId } = await prisma.$transaction(async (tx) => {
    let studentId = str(fd, "studentId");
    if (!studentId) {
      const name = str(fd, "newName");
      if (!name) throw new UserError("Выберите студента или введите имя нового");
      studentId = (await tx.student.create({ data: { name, phone: opt(fd, "newPhone") } })).id;
    }
    const leadId = await resolveLead(tx, { studentId, leadId: opt(fd, "leadId"), authorId: viewer.id, keeperId });
    // Nobody sold it, so the deal is the only place where somebody answers for the client and the rest of the money.
    if (!managerId && !leadId) throw new UserError("Продажа без менеджера: укажите телефон клиента — по нему появится сделка, и будет кому напомнить о доплате");
    // A deal nobody answered for gets its keeper; one that already has a responsible keeps them.
    if (leadId) {
      const had = await tx.lead.updateMany({ where: { id: leadId, responsibleId: null }, data: { responsibleId: keeperId } });
      if (had.count) {
        const who = await tx.user.findUnique({ where: { id: keeperId }, select: { name: true, email: true } });
        await tx.leadEvent.create({ data: { leadId, kind: "RESPONSIBLE", authorId: viewer.id, text: `Ответственный: не назначен → ${who?.name ?? who?.email ?? "—"}` } });
      }
    }
    const sale = await tx.sale.create({ data: { ...data, studentId, managerId, branchId: branch.id, leadId, priceListId: list?.id ?? null, ...(at ? { createdAt: at } : {}) } });
    if (leadId) {
      await tx.lead.update({ where: { id: leadId }, data: { budget: data.amount } });
      await tx.leadEvent.create({ data: { leadId, kind: "FIELD", authorId: viewer.id, text: `Оформлен заказ на ${fmtMoney(data.amount)}${data.packageName ? `: ${data.packageName}` : ""}${manual ? " — цена задана вручную (продажа по старым условиям)" : ""}${managerId ? "" : ". Без менеджера: клиент пришёл сам"}` } });
    }
    // Buying at the desk right after the trial is the mark itself: a started trial without one counts as held.
    await heldByPurchaseTx(tx, { leadId, studentId }, viewer.id);
    if (pay > 0) await recordPayment(tx, { saleId: sale.id, amount: pay, method: method(fd), authorId: viewer.id, at, dueDay });
    else if (dueDay) await setDueDay(tx, { saleId: sale.id, day: dueDay, authorId: viewer.id });
    // No money yet: a deal that was marked won before the order existed goes back to «Принимают решение».
    else if (leadId) await syncLead(tx, sale.id, viewer.id);
    return { saleId: sale.id, leadId };
  });
  if (leadId) emit({ kind: "lead", leadId });
  redirect(`/dashboard/sales/${saleId}`);
});

/**
 * Changing what the client buys, until the order is paid in full.
 * Once any money is in, the price version is fixed: the new set is priced with the same one.
 */
export const updateOrder = formAction(async (fd) => {
  const viewer = await requireRole("ADMIN", "BRANCH_MANAGER", "SALES");
  const id = req(fd, "id", "id");
  const leadId = await prisma.$transaction(async (tx) => {
    await lockSale(tx, id);
    const sale = await tx.sale.findUnique({ where: { id }, include: { payments: true, branch: true, priceList: true } });
    if (!sale || !sale.branch) throw new UserError("Заказ не найден");
    assertSells(viewer, sale.branch);
    const state = orderState(sale);
    if (state.status === "CANCELLED") throw new UserError("Заказ отменён");
    // A paid order is closed for sellers; those who answer for the branch can still correct a record entered afterwards.
    if (state.status === "PAID" && !canBackfill(viewer)) throw new UserError("Заказ оплачен полностью — состав уже не меняется");
    const manual = bool(fd, "manualPrice");
    if ((manual || sale.manualPrice) && !canBackfill(viewer)) throw new UserError("Заказ со своей ценой меняет администратор или менеджер филиала");
    const locked = state.paid > 0 && sale.priceList ? { id: sale.priceList.id, data: parsePrices(sale.priceList.data) } : null;
    const list = manual ? null : locked ?? (await currentPriceList(tx, sale.branch.id));
    if (!manual && !list) throw new UserError("У филиала нет прайса");
    const hasAutodrom = await autodromExists(tx);
    const data = manual ? manualData(fd, sale.branch, hasAutodrom) : orderData(fd, list!.data, sale.branch, hasAutodrom);
    if (data.amount < state.paid) throw new UserError(`Клиент уже внёс ${fmtMoney(state.paid)} — это больше новой суммы. Отмените заказ с возвратом и оформите новый.`);
    await tx.sale.update({ where: { id }, data: { ...data, priceListId: list?.id ?? null } });
    if (sale.leadId && (data.amount !== sale.amount || manual !== sale.manualPrice)) {
      const how = manual === sale.manualPrice ? "Состав заказа изменён" : manual ? "Цена заказа задана вручную (продажа по старым условиям)" : "Заказ пересчитан по прайсу";
      await tx.leadEvent.create({ data: { leadId: sale.leadId, kind: "FIELD", authorId: viewer.id, text: `${how}: ${fmtMoney(sale.amount)} → ${fmtMoney(data.amount)}` } });
    }
    return syncLead(tx, id, viewer.id);
  });
  if (leadId) emit({ kind: "lead", leadId });
  refresh();
  return { message: "Заказ обновлён" };
});

export const addPayment = formAction(async (fd) => {
  const viewer = await requireRole("ADMIN", "BRANCH_MANAGER", "SALES");
  const leadId = await prisma.$transaction((tx) =>
    recordPayment(tx, { saleId: req(fd, "saleId", "Заказ"), amount: int(fd, "payAmount", { min: 1, label: "Сумма" }), method: method(fd), note: opt(fd, "payNote"), authorId: viewer.id, at: paidOn(fd, viewer), dueDay: opt(fd, "dueDay") }),
  );
  if (leadId) emit({ kind: "lead", leadId });
  refresh();
  return { message: "Оплата принята" };
});

/** «Доплатит до»: sets the day the client promised to pay the rest, or moves it (a move needs a reason). */
export const moveDueDay = formAction(async (fd) => {
  const viewer = await requireRole("ADMIN", "BRANCH_MANAGER", "SALES");
  const saleId = req(fd, "saleId", "Заказ");
  const sale = await prisma.sale.findUnique({ where: { id: saleId }, select: { managerId: true, branch: true } });
  if (!sale) throw new UserError("Заказ не найден");
  if (viewer.role === "SALES" && sale.managerId !== viewer.id) throw new AccessError("Это не ваш заказ");
  if (viewer.role === "BRANCH_MANAGER" && !(sale.branch && canSellFor(viewer, sale.branch))) throw new AccessError("Это не ваш филиал");
  const leadId = await prisma.$transaction((tx) => setDueDay(tx, { saleId, day: date(fd, "dueDay", "День доплаты"), reason: opt(fd, "reason"), authorId: viewer.id }));
  if (leadId) emit({ kind: "lead", leadId });
  refresh();
  return { message: "День доплаты сохранён" };
});

/**
 * A seat in a theory group, taken from the order: the client has just paid something and the group that
 * suits them has room. Sellers seat a client who sits nowhere; moving between groups stays with the branch.
 */
export const seatFromOrder = formAction(async (fd) => {
  const viewer = await requireRole("ADMIN", "BRANCH_MANAGER", "SALES");
  const saleId = req(fd, "saleId", "Заказ");
  const groupId = req(fd, "groupId", "Группа");
  const [sale, group] = await Promise.all([
    prisma.sale.findUnique({ where: { id: saleId }, select: { studentId: true, managerId: true, theoryFormat: true, cancelledAt: true, branch: true } }),
    prisma.group.findUnique({ where: { id: groupId }, select: { branchId: true } }),
  ]);
  if (!sale || !group || sale.cancelledAt) throw new UserError("Заказ или группа не найдены");
  if (sale.theoryFormat !== "OFFLINE") throw new UserError("В группу записывают по заказу с очной теорией");
  if (viewer.role === "SALES" && sale.managerId !== viewer.id) throw new AccessError("Это не ваш заказ");
  if (viewer.role === "BRANCH_MANAGER" && !(sale.branch && canSellFor(viewer, sale.branch) && viewer.branchId === group.branchId)) throw new AccessError("Это не ваш филиал");
  const placed = await scheduleTx((tx) => placeInGroup(tx, { groupId, studentId: sale.studentId, authorId: viewer.id, mayMove: null, needPrepaid: true }));
  for (const leadId of placed.leadIds) emit({ kind: "lead", leadId });
  refresh();
  return { message: placed.message };
});

/**
 * Who sold the order and who looks after its deal, corrected afterwards — also on orders long paid.
 * The share of every payment of the order moves with the seller, for weeks that are already paid out too,
 * so only the administrator does this.
 */
export const setOrderPeople = formAction(async (fd) => {
  const viewer = await requireRole("ADMIN");
  const saleId = req(fd, "saleId", "Заказ");
  const raw = req(fd, "managerId", "Кто продал");
  const keeperRaw = opt(fd, "responsibleId");
  const name = (u: { name: string | null; email: string | null } | null, none: string) => (u ? (u.name ?? u.email ?? "—") : none);
  const result = await prisma.$transaction(async (tx) => {
    await lockSale(tx, saleId);
    const sale = await tx.sale.findUnique({
      where: { id: saleId },
      select: { managerId: true, manager: { select: { name: true, email: true } }, lead: { select: { id: true, responsibleId: true, responsible: { select: { name: true, email: true } } } } },
    });
    if (!sale) throw new UserError("Заказ не найден");
    const done: string[] = [];

    const next = raw === NO_SELLER ? null : await tx.user.findFirst({ where: { id: raw, OR: [{ role: { in: [...SELLER_ROLES] } }, { id: sale.managerId ?? "" }] }, select: { id: true, name: true, email: true } });
    if (raw !== NO_SELLER && !next) throw new UserError("Продавцом может быть менеджер по продажам или менеджер филиала");
    if ((next?.id ?? null) !== sale.managerId) {
      await tx.sale.update({ where: { id: saleId }, data: { managerId: next?.id ?? null } });
      const text = `Кто продал: ${name(sale.manager, "без менеджера")} → ${name(next, "без менеджера")}`;
      if (sale.lead) await tx.leadEvent.create({ data: { leadId: sale.lead.id, kind: "FIELD", authorId: viewer.id, text } });
      done.push(text);
    }

    // The deal's responsible: its open tasks («Получить доплату» and the rest) go with them.
    if (sale.lead && keeperRaw && keeperRaw !== sale.lead.responsibleId) {
      const keeper = await tx.user.findFirst({ where: { id: keeperRaw, role: { in: ["ADMIN", "BRANCH_MANAGER", "SALES"] } }, select: { id: true, name: true, email: true } });
      if (!keeper) throw new UserError("Вести сделку может сотрудник: администратор или менеджер");
      await tx.lead.update({ where: { id: sale.lead.id }, data: { responsibleId: keeper.id } });
      await tx.leadTask.updateMany({ where: { leadId: sale.lead.id, doneAt: null, OR: [{ assigneeId: sale.lead.responsibleId }, { assigneeId: null }] }, data: { assigneeId: keeper.id } });
      const text = `Ответственный: ${name(sale.lead.responsible, "не назначен")} → ${name(keeper, "—")}`;
      await tx.leadEvent.create({ data: { leadId: sale.lead.id, kind: "RESPONSIBLE", authorId: viewer.id, text } });
      done.push(text);
    }
    return { leadId: sale.lead?.id ?? null, done };
  });
  if (result.leadId && result.done.length) emit({ kind: "lead", leadId: result.leadId });
  refresh();
  return { message: result.done.length ? result.done.join(". ") : "Ничего не изменилось" };
});

/**
 * The real day of a payment, or of the sale itself, for records entered afterwards:
 * revenue and sales are counted on that day.
 */
export const setOrderDate = formAction(async (fd) => {
  const viewer = await requireRole("ADMIN", "BRANCH_MANAGER");
  const day = date(fd, "day", "Дата");
  const today = todayLocal();
  if (day > today) throw new UserError("Дата не может быть в будущем");
  if (day < "2020-01-01") throw new UserError("«Дата»: неверная дата");
  const at = day === today ? new Date() : parseLocal(day, "12:00");
  const paymentId = opt(fd, "paymentId");
  const result = await prisma.$transaction(async (tx) => {
    const payment = paymentId ? await tx.payment.findUnique({ where: { id: paymentId } }) : null;
    if (paymentId && !payment) throw new UserError("Платёж не найден");
    const saleId = payment?.saleId ?? req(fd, "saleId", "Заказ");
    await lockSale(tx, saleId);
    const sale = await tx.sale.findUnique({ where: { id: saleId }, include: { branch: true } });
    if (!sale) throw new UserError("Заказ не найден");
    if (viewer.role === "BRANCH_MANAGER") {
      if (!sale.branch) throw new UserError("Заказ без филиала меняет администратор");
      assertSells(viewer, sale.branch);
    }
    const was = payment ? payment.createdAt : sale.createdAt;
    if (todayLocal(was) === day) return null;
    if (payment) await tx.payment.update({ where: { id: payment.id }, data: { createdAt: at } });
    else await tx.sale.update({ where: { id: sale.id }, data: { createdAt: at } });
    const text = payment ? `Дата оплаты ${fmtMoney(payment.amount)} исправлена: ${fmtDate(was)} → ${fmtDate(at)}` : `Дата продажи исправлена: ${fmtDate(was)} → ${fmtDate(at)}`;
    if (sale.leadId) await tx.leadEvent.create({ data: { leadId: sale.leadId, kind: "FIELD", authorId: viewer.id, text } });
    return { leadId: sale.leadId, text };
  });
  if (result?.leadId) emit({ kind: "lead", leadId: result.leadId });
  refresh();
  return result ? { message: result.text } : null;
});

export const undoPayment = formAction(async (fd) => {
  const viewer = await requireRole("ADMIN");
  const leadId = await prisma.$transaction((tx) => cancelPayment(tx, req(fd, "id", "id"), viewer.id));
  if (leadId) emit({ kind: "lead", leadId });
  refresh();
  return null;
});

export const cancelSale = formAction(async (fd) => {
  const viewer = await requireRole("ADMIN", "BRANCH_MANAGER");
  const leadId = await prisma.$transaction((tx) =>
    cancelOrder(tx, { saleId: req(fd, "id", "id"), refund: int(fd, "refund", { label: "Возврат" }), reason: req(fd, "reason", "Причина отмены"), authorId: viewer.id }),
  );
  if (leadId) emit({ kind: "lead", leadId });
  refresh();
  return { message: "Заказ отменён" };
});

/** Certificate and hand-over marks on an order. */
export const markOrder = formAction(async (fd) => {
  const viewer = await requireRole("ADMIN", "BRANCH_MANAGER", "SALES");
  const id = req(fd, "id", "id");
  const what = str(fd, "what");
  const leadId = await prisma.$transaction(async (tx) => {
    if (what === "certLaunch") return launchCert(tx, id, viewer.id);
    if (what === "certReceive") return receiveCert(tx, id, viewer.id);
    const sale = await tx.sale.findUnique({ where: { id } });
    if (!sale || sale.cancelledAt) throw new UserError("Заказ не найден или отменён");
    const now = new Date();
    if (what === "spravka" && sale.spravka) {
      await tx.sale.update({ where: { id }, data: { spravkaIssuedAt: sale.spravkaIssuedAt ? null : now } });
      if (sale.leadId) await tx.leadEvent.create({ data: { leadId: sale.leadId, kind: "FIELD", authorId: viewer.id, text: sale.spravkaIssuedAt ? "Отметка «справка 073у выдана» снята" : "Справка 073у выдана" } });
    } else if (what === "pdd" && sale.pddSubscription) {
      await tx.sale.update({ where: { id }, data: { pddOpenedAt: sale.pddOpenedAt ? null : now } });
      if (sale.leadId) await tx.leadEvent.create({ data: { leadId: sale.leadId, kind: "FIELD", authorId: viewer.id, text: sale.pddOpenedAt ? "Отметка «доступ к тестам ПДД открыт» снята" : "Доступ к тестам ПДД открыт" } });
    } else throw new UserError("Неизвестное действие");
    return sale.leadId;
  });
  if (leadId) emit({ kind: "lead", leadId });
  refresh();
  return null;
});

/** A new version of the branch's prices. Older versions stay as they were; orders already priced keep theirs. */
export const savePriceList = formAction(async (fd) => {
  const viewer = await requireRole("ADMIN");
  const branch = await prisma.branch.findUniqueOrThrow({ where: { id: req(fd, "branchId", "Филиал") } });
  let data: PriceData;
  try {
    data = parsePrices(JSON.parse(req(fd, "data", "Прайс")));
  } catch (e) {
    throw new UserError((e as Error).message);
  }
  if (data.todayDiscountPct > branch.maxDiscountPct) throw new UserError(`Скидка «сегодня» больше предела филиала (${branch.maxDiscountPct}%)`);
  if (branch.autodrom) {
    const withTheory = data.packages.find((p) => p.theory);
    if (withTheory) throw new UserError(`«${withTheory.name}»: в «Автодроме» теория не продаётся — уберите её из пакета`);
    data.theory = 0;
  } else if (await autodromExists(prisma)) {
    const driving = data.packages.find(isDrivingPackage);
    if (driving) throw new UserError(`«${driving.name}»: пакет только с вождением продаёт филиал «Автодром» — добавьте его в прайс «Автодрома»`);
  }
  const current = await currentPriceList(prisma, branch.id);
  if (current && JSON.stringify(parsePrices(current.data)) === JSON.stringify(data)) throw new UserError("Цены не изменились — новая версия не нужна");
  await prisma.priceList.create({ data: { branchId: branch.id, data: data as object, note: opt(fd, "note"), authorId: viewer.id } });
  refresh();
  return { message: "Новая версия прайса сохранена. Новые заказы считаются по ней." };
});
