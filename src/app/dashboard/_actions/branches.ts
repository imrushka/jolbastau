"use server";

import { redirect } from "next/navigation";
import { refresh } from "next/cache";
import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma/client";
import { assertBranch, isShared, requireRole } from "@/lib/lms/access";
import { scheduleTx } from "@/lib/lms/booking";
import { syncOverbookedTasks } from "@/lib/lms/tasks";
import { assertTrialsCovered } from "@/lib/lms/trials";
import { defaultPrices } from "@/lib/lms/pricing";
import { bool, formAction, int, ints, opt, req, str, time, UserError } from "./util";

/** Rooms that take trial lessons, in the order they are tried. Rewrites the numbers as 1, 2, 3… */
async function saveTrialOrder(tx: Prisma.TransactionClient, branchId: string, ids: string[]) {
  await tx.room.updateMany({ where: { branchId, id: { notIn: ids } }, data: { trialPriority: null } });
  for (const [i, id] of ids.entries()) await tx.room.update({ where: { id }, data: { trialPriority: i + 1 } });
}

function trialOrder(tx: Prisma.TransactionClient, branchId: string) {
  return tx.room.findMany({ where: { branchId, trialPriority: { not: null } }, orderBy: [{ trialPriority: "asc" }, { name: "asc" }], select: { id: true } }).then((r) => r.map((x) => x.id));
}

function branchData(fd: FormData) {
  const opensAt = time(fd, "opensAt", "Открытие");
  const closesAt = time(fd, "closesAt", "Закрытие");
  if (closesAt <= opensAt) throw new UserError("Время закрытия должно быть позже открытия");
  const workDays = ints(fd, "workDays").filter((d) => d >= 1 && d <= 7);
  if (workDays.length === 0) throw new UserError("Выберите рабочие дни");
  return { name: req(fd, "name", "Название"), address: req(fd, "address", "Адрес"), opensAt, closesAt, workDays };
}

/** Discount cap, certificate term and who looks after sales without a manager: the administrator's settings. */
async function saleSettings(fd: FormData) {
  const maxDiscountPct = int(fd, "maxDiscountPct", { label: "Максимальная скидка" });
  if (maxDiscountPct > 100) throw new UserError("Максимальная скидка — от 0 до 100%");
  const keeperId = opt(fd, "keeperId");
  if (keeperId && !(await prisma.user.count({ where: { id: keeperId, role: { in: ["ADMIN", "BRANCH_MANAGER", "SALES"] } } }))) throw new UserError("Вести сделки может сотрудник: администратор или менеджер");
  return { maxDiscountPct, certDays: int(fd, "certDays", { min: 1, label: "Срок сертификата" }), keeperId };
}

export const createBranch = formAction(async (fd) => {
  const viewer = await requireRole("ADMIN");
  const kind = (["school", "online", "autodrom"] as const).find((k) => k === str(fd, "kind")) ?? "school";
  if (kind === "autodrom" && (await prisma.branch.count({ where: { autodrom: true } }))) throw new UserError("Филиал «Автодром» уже есть — второй не нужен");
  // A new branch starts with the current poster prices; the administrator edits them on the branch page.
  const b = await prisma.branch.create({
    data: { ...branchData(fd), ...(await saleSettings(fd)), online: kind === "online", autodrom: kind === "autodrom", priceLists: { create: { data: defaultPrices(kind) as object, note: "Стартовый прайс", authorId: viewer.id } } },
  });
  redirect(`/dashboard/branches/${b.id}`);
});

export const updateBranch = formAction(async (fd) => {
  const viewer = await requireRole("ADMIN", "BRANCH_MANAGER");
  const id = req(fd, "id", "id");
  assertBranch(viewer, id);
  const data = { ...branchData(fd), ...(viewer.role === "ADMIN" ? await saleSettings(fd) : {}) };
  // Shorter hours or fewer working days must not strand a booked trial.
  await scheduleTx(async (tx) => {
    await tx.branch.update({ where: { id }, data });
    await assertTrialsCovered(tx, { branchId: id });
  });
  refresh();
  return { message: "Сохранено" };
});

/** The smallest group a branch opens: how many prepaid people with matching hours make «можно открывать». */
export const setGroupMin = formAction(async (fd) => {
  const viewer = await requireRole("ADMIN", "BRANCH_MANAGER");
  const id = req(fd, "branchId", "Филиал");
  assertBranch(viewer, id);
  const groupMin = int(fd, "groupMin", { min: 1, label: "Минимум" });
  if (groupMin > 30) throw new UserError("Минимум — от 1 до 30 человек");
  await prisma.branch.update({ where: { id }, data: { groupMin } });
  refresh();
  return { message: `Группу предлагаем открыть, когда с предоплатой ждут ${groupMin} чел.` };
});

export const deleteBranch = formAction(async (fd) => {
  await requireRole("ADMIN");
  const id = req(fd, "id", "id");
  const [groups, lessons] = await Promise.all([
    prisma.group.count({ where: { branchId: id } }),
    prisma.lesson.count({ where: { branchId: id } }),
  ]);
  if (groups || lessons) throw new UserError("В филиале есть группы или занятия — сначала удалите их");
  if (await prisma.sale.count({ where: { branchId: id } })) throw new UserError("В филиале есть продажи — удалить его нельзя");
  await prisma.branch.delete({ where: { id } });
  redirect("/dashboard/branches");
});

export const createRoom = formAction(async (fd) => {
  const viewer = await requireRole("ADMIN", "BRANCH_MANAGER");
  const branchId = req(fd, "branchId", "Филиал");
  assertBranch(viewer, branchId);
  if (isShared(await prisma.branch.findUniqueOrThrow({ where: { id: branchId } }))) throw new UserError("У этого филиала нет аудиторий");
  await prisma.$transaction(async (tx) => {
    const room = await tx.room.create({ data: { branchId, name: req(fd, "name", "Название"), capacity: int(fd, "capacity", { min: 1, label: "Вместимость" }) } });
    if (bool(fd, "trial")) await saveTrialOrder(tx, branchId, [...(await trialOrder(tx, branchId)), room.id]);
  });
  refresh();
  return { message: "Аудитория добавлена" };
});

export const updateRoom = formAction(async (fd) => {
  const viewer = await requireRole("ADMIN", "BRANCH_MANAGER");
  const room = await prisma.room.findUniqueOrThrow({ where: { id: req(fd, "id", "id") } });
  assertBranch(viewer, room.branchId);
  const capacity = int(fd, "capacity", { min: 1, label: "Вместимость" });
  // Capacity cuts are allowed; groups that no longer fit get flagged and a task is opened.
  await prisma.$transaction(async (tx) => {
    await tx.room.update({ where: { id: room.id }, data: { name: str(fd, "name") || room.name, capacity } });
    await syncOverbookedTasks(tx, { roomId: room.id }, viewer.id);
  });
  refresh();
  return { message: "Сохранено" };
});

export const deleteRoom = formAction(async (fd) => {
  const viewer = await requireRole("ADMIN", "BRANCH_MANAGER");
  const room = await prisma.room.findUniqueOrThrow({ where: { id: req(fd, "id", "id") } });
  assertBranch(viewer, room.branchId);
  if (await prisma.group.count({ where: { roomId: room.id } })) throw new UserError("Аудиторию использует группа");
  const ahead = await prisma.lesson.count({ where: { roomId: room.id, status: "SCHEDULED", endsAt: { gt: new Date() } } });
  if (ahead) throw new UserError(`В аудитории ещё стоят занятия (${ahead}) — перенесите или отмените их, потом удаляйте`);
  await prisma.room.delete({ where: { id: room.id } });
  refresh();
  return null;
});

/** The trial list of a branch: add a room to the end, take it out, or move it one step up or down. */
export const setTrialRoom = formAction(async (fd) => {
  const viewer = await requireRole("ADMIN", "BRANCH_MANAGER");
  const room = await prisma.room.findUniqueOrThrow({ where: { id: req(fd, "id", "id") } });
  assertBranch(viewer, room.branchId);
  const what = str(fd, "what");
  await scheduleTx(async (db) => {
    const tx = db as Prisma.TransactionClient;
    const ids = await trialOrder(tx, room.branchId);
    const i = ids.indexOf(room.id);
    if (what === "add" && i === -1) ids.push(room.id);
    else if (what === "remove" && i !== -1) ids.splice(i, 1);
    else if ((what === "up" || what === "down") && i !== -1) {
      const j = what === "up" ? i - 1 : i + 1;
      if (j < 0 || j >= ids.length) return;
      [ids[i], ids[j]] = [ids[j], ids[i]];
    } else return;
    await saveTrialOrder(tx, room.branchId, ids);
    if (what === "remove") await assertTrialsCovered(tx, { branchId: room.branchId });
  });
  refresh();
  return null;
});
