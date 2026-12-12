"use server";

import { redirect } from "next/navigation";
import { refresh } from "next/cache";
import { prisma } from "@/lib/prisma";
import { assertBranch, requireRole } from "@/lib/lms/access";
import { syncOverbookedTasks } from "@/lib/lms/tasks";
import { defaultPrices } from "@/lib/lms/pricing";
import { bool, formAction, int, ints, req, str, time, UserError } from "./util";

function priority(fd: FormData): number | null {
  const raw = str(fd, "trialPriority");
  if (!raw) return null;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 1) throw new UserError("Приоритет для пробных — целое число от 1 (или пусто)");
  return n;
}

function branchData(fd: FormData) {
  const opensAt = time(fd, "opensAt", "Открытие");
  const closesAt = time(fd, "closesAt", "Закрытие");
  if (closesAt <= opensAt) throw new UserError("Время закрытия должно быть позже открытия");
  const workDays = ints(fd, "workDays").filter((d) => d >= 1 && d <= 7);
  if (workDays.length === 0) throw new UserError("Выберите рабочие дни");
  return { name: req(fd, "name", "Название"), address: req(fd, "address", "Адрес"), opensAt, closesAt, workDays };
}

/** Discount cap and certificate term: the administrator's settings. */
function saleSettings(fd: FormData) {
  const maxDiscountPct = int(fd, "maxDiscountPct", { label: "Максимальная скидка" });
  if (maxDiscountPct > 100) throw new UserError("Максимальная скидка — от 0 до 100%");
  return { maxDiscountPct, certDays: int(fd, "certDays", { min: 1, label: "Срок сертификата" }) };
}

export const createBranch = formAction(async (fd) => {
  const viewer = await requireRole("ADMIN");
  const online = bool(fd, "online");
  // A new branch starts with the current poster prices; the administrator edits them on the branch page.
  const b = await prisma.branch.create({
    data: { ...branchData(fd), ...saleSettings(fd), online, priceLists: { create: { data: defaultPrices(online) as object, note: "Стартовый прайс", authorId: viewer.id } } },
  });
  redirect(`/dashboard/branches/${b.id}`);
});

export const updateBranch = formAction(async (fd) => {
  const viewer = await requireRole("ADMIN", "BRANCH_MANAGER");
  const id = req(fd, "id", "id");
  assertBranch(viewer, id);
  await prisma.branch.update({ where: { id }, data: { ...branchData(fd), ...(viewer.role === "ADMIN" ? saleSettings(fd) : {}) } });
  refresh();
  return { message: "Сохранено" };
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
  if ((await prisma.branch.findUniqueOrThrow({ where: { id: branchId } })).online) throw new UserError("У онлайн-филиала нет аудиторий");
  await prisma.room.create({
    data: { branchId, name: req(fd, "name", "Название"), capacity: int(fd, "capacity", { min: 1, label: "Вместимость" }), trialPriority: priority(fd) },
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
    await tx.room.update({ where: { id: room.id }, data: { name: str(fd, "name") || room.name, capacity, trialPriority: priority(fd) } });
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
  await prisma.room.delete({ where: { id: room.id } });
  refresh();
  return null;
});
