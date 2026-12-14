"use server";

import { redirect } from "next/navigation";
import { refresh } from "next/cache";
import { prisma } from "@/lib/prisma";
import { assertBranch, requireRole, type Viewer } from "@/lib/lms/access";
import { emit } from "@/lib/crm/bus";
import { cancelOrder, cancelPayment, currentPriceList, launchCert, lockSale, receiveCert, recordPayment, resolveLead, syncLead } from "@/lib/lms/orders";
import { MIN_PAYMENT, orderState, parsePrices, priceOrder, type OrderInput, type PriceData } from "@/lib/lms/pricing";
import { THEORY_COURSE_MIN } from "@/lib/lms/schedule";
import { fmtMoney } from "@/lib/lms/time";
import { bool, formAction, int, opt, req, str, UserError } from "./util";

const METHODS = ["KASPI", "KASPI_RED", "CASH", "CARD", "OTHER"] as const;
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
function orderData(fd: FormData, prices: PriceData, branch: { online: boolean; maxDiscountPct: number }) {
  const input = orderInput(fd);
  if (input.packageId && !prices.packages.some((p) => p.id === input.packageId)) throw new UserError("Такого пакета нет в прайсе этого филиала");
  if (input.discountPct > branch.maxDiscountPct) throw new UserError(`Скидка не может быть больше ${branch.maxDiscountPct}% — это предел филиала`);
  const discountReason = opt(fd, "discountReason");
  if (input.discountPct > 0 && !discountReason) throw new UserError("Укажите причину скидки");
  const price = priceOrder(prices, input);
  if (price.listPrice === 0) throw new UserError("Заказ пустой — выберите пакет или добавьте хотя бы одну позицию");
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
    note: opt(fd, "note"),
  } as const;
}

async function pickBranch(viewer: Viewer, fd: FormData) {
  const branchId = viewer.role === "BRANCH_MANAGER" ? viewer.branchId : opt(fd, "branchId");
  if (!branchId) throw new UserError("Выберите филиал — от него зависит прайс");
  return prisma.branch.findUniqueOrThrow({ where: { id: branchId } });
}

/** A new order: for a client from a deal, an existing student, or someone who just walked in. The first payment can be taken at once. */
export const createOrder = formAction(async (fd) => {
  const viewer = await requireRole("ADMIN", "BRANCH_MANAGER", "SALES");
  const branch = await pickBranch(viewer, fd);
  const list = await currentPriceList(prisma, branch.id);
  if (!list) throw new UserError(`У филиала «${branch.name}» ещё нет прайса — его заполняет администратор на странице филиала`);
  const data = orderData(fd, list.data, branch);
  const pay = int(fd, "payAmount", { label: "Оплата сейчас" });
  if (pay > data.amount) throw new UserError(`Оплата больше суммы заказа (${fmtMoney(data.amount)})`);
  if (pay > 0 && pay < Math.min(MIN_PAYMENT, data.amount)) throw new UserError(`Минимальная предоплата — ${fmtMoney(MIN_PAYMENT)}`);
  const managerId = viewer.role === "ADMIN" ? opt(fd, "managerId") ?? viewer.id : viewer.id;

  const { saleId, leadId } = await prisma.$transaction(async (tx) => {
    let studentId = str(fd, "studentId");
    if (!studentId) {
      const name = str(fd, "newName");
      if (!name) throw new UserError("Выберите студента или введите имя нового");
      studentId = (await tx.student.create({ data: { name, phone: opt(fd, "newPhone") } })).id;
    }
    const leadId = await resolveLead(tx, { studentId, leadId: opt(fd, "leadId"), authorId: viewer.id });
    const sale = await tx.sale.create({ data: { ...data, studentId, managerId, branchId: branch.id, leadId, priceListId: list.id } });
    if (leadId) {
      await tx.lead.update({ where: { id: leadId }, data: { budget: data.amount } });
      await tx.leadEvent.create({ data: { leadId, kind: "FIELD", authorId: viewer.id, text: `Оформлен заказ на ${fmtMoney(data.amount)}${data.packageName ? `: ${data.packageName}` : ""}` } });
    }
    if (pay > 0) await recordPayment(tx, { saleId: sale.id, amount: pay, method: method(fd), authorId: viewer.id });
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
    if (viewer.role === "BRANCH_MANAGER") assertBranch(viewer, sale.branch.id);
    const state = orderState(sale);
    if (state.status === "CANCELLED") throw new UserError("Заказ отменён");
    if (state.status === "PAID") throw new UserError("Заказ оплачен полностью — состав уже не меняется");
    const locked = state.paid > 0 && sale.priceList ? { id: sale.priceList.id, data: parsePrices(sale.priceList.data) } : null;
    const list = locked ?? (await currentPriceList(tx, sale.branch.id));
    if (!list) throw new UserError("У филиала нет прайса");
    const data = orderData(fd, list.data, sale.branch);
    if (data.amount < state.paid) throw new UserError(`Клиент уже внёс ${fmtMoney(state.paid)} — это больше новой суммы. Отмените заказ с возвратом и оформите новый.`);
    await tx.sale.update({ where: { id }, data: { ...data, priceListId: list.id } });
    if (sale.leadId && data.amount !== sale.amount) {
      await tx.leadEvent.create({ data: { leadId: sale.leadId, kind: "FIELD", authorId: viewer.id, text: `Состав заказа изменён: ${fmtMoney(sale.amount)} → ${fmtMoney(data.amount)}` } });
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
    recordPayment(tx, { saleId: req(fd, "saleId", "Заказ"), amount: int(fd, "payAmount", { min: 1, label: "Сумма" }), method: method(fd), note: opt(fd, "payNote"), authorId: viewer.id }),
  );
  if (leadId) emit({ kind: "lead", leadId });
  refresh();
  return { message: "Оплата принята" };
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
  const current = await currentPriceList(prisma, branch.id);
  if (current && JSON.stringify(parsePrices(current.data)) === JSON.stringify(data)) throw new UserError("Цены не изменились — новая версия не нужна");
  await prisma.priceList.create({ data: { branchId: branch.id, data: data as object, note: opt(fd, "note"), authorId: viewer.id } });
  refresh();
  return { message: "Новая версия прайса сохранена. Новые заказы считаются по ней." };
});
