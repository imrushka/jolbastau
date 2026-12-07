"use server";

import { redirect } from "next/navigation";
import { refresh } from "next/cache";
import { prisma } from "@/lib/prisma";
import { assertBranch, requireRole } from "@/lib/lms/access";
import { syncOverbookedTasks } from "@/lib/lms/tasks";
import { formAction, int, ints, req, str, time, UserError } from "./util";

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

export const createBranch = formAction(async (fd) => {
  await requireRole("ADMIN");
  const b = await prisma.branch.create({ data: branchData(fd) });
  redirect(`/dashboard/branches/${b.id}`);
});

export const updateBranch = formAction(async (fd) => {
  const viewer = await requireRole("ADMIN", "BRANCH_MANAGER");
  const id = req(fd, "id", "id");
  assertBranch(viewer, id);
  await prisma.branch.update({ where: { id }, data: branchData(fd) });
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
  await prisma.branch.delete({ where: { id } });
  redirect("/dashboard/branches");
});

export const createRoom = formAction(async (fd) => {
  const viewer = await requireRole("ADMIN", "BRANCH_MANAGER");
  const branchId = req(fd, "branchId", "Филиал");
  assertBranch(viewer, branchId);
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
