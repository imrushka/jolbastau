"use server";

import bcrypt from "bcryptjs";
import { refresh } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/lms/access";
import { formAction, opt, req, str, UserError } from "./util";

const STAFF_ROLES = ["ADMIN", "BRANCH_MANAGER", "SALES"] as const;
type StaffRole = (typeof STAFF_ROLES)[number];

function role(fd: FormData): StaffRole {
  const r = str(fd, "role") as StaffRole;
  if (!STAFF_ROLES.includes(r)) throw new UserError("Выберите роль");
  return r;
}

function branchFor(r: StaffRole, fd: FormData): string | null {
  if (r !== "BRANCH_MANAGER") return null;
  const b = opt(fd, "branchId");
  if (!b) throw new UserError("Менеджеру филиала нужно выбрать филиал");
  return b;
}

export const createStaff = formAction(async (fd) => {
  await requireRole("ADMIN");
  const r = role(fd);
  if (r === "ADMIN") throw new UserError("Главный администратор один — добавить ещё одного нельзя");
  const password = req(fd, "password", "Пароль");
  if (password.length < 8) throw new UserError("Пароль — минимум 8 символов");
  await prisma.user.create({
    data: {
      name: req(fd, "name", "Имя"),
      email: req(fd, "email", "Email").toLowerCase(),
      role: r,
      branchId: branchFor(r, fd),
      passwordHash: await bcrypt.hash(password, 12),
    },
  });
  refresh();
  return { message: "Сотрудник добавлен" };
});

export const updateStaff = formAction(async (fd) => {
  const viewer = await requireRole("ADMIN");
  const id = req(fd, "id", "id");
  const r = role(fd);
  const target = await prisma.user.findUniqueOrThrow({ where: { id }, select: { role: true } });
  if (id === viewer.id && r !== "ADMIN") throw new UserError("Нельзя снять с себя роль администратора");
  if (r === "ADMIN" && target.role !== "ADMIN") throw new UserError("Главный администратор один — назначить ещё одного нельзя");
  if (target.role === "ADMIN" && r !== "ADMIN") throw new UserError("Роль главного администратора не меняется");
  const password = str(fd, "password");
  if (password && password.length < 8) throw new UserError("Пароль — минимум 8 символов");
  await prisma.user.update({
    where: { id },
    data: { role: r, branchId: branchFor(r, fd), ...(password ? { passwordHash: await bcrypt.hash(password, 12) } : {}) },
  });
  refresh();
  return { message: "Сохранено" };
});

export const deleteStaff = formAction(async (fd) => {
  const viewer = await requireRole("ADMIN");
  const id = req(fd, "id", "id");
  if (id === viewer.id) throw new UserError("Нельзя удалить самого себя");
  await prisma.user.delete({ where: { id } });
  refresh();
  return null;
});
