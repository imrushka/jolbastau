"use server";

import bcrypt from "bcryptjs";
import { redirect } from "next/navigation";
import { refresh } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/lms/access";
import { scheduleTx } from "@/lib/lms/booking";
import { assertTrialsCovered } from "@/lib/lms/trials";
import { bool, formAction, int, opt, req, str, UserError } from "./util";

function teacherData(fd: FormData) {
  return {
    name: req(fd, "name", "Имя"),
    phone: opt(fd, "phone"),
    hourlyRate: int(fd, "hourlyRate", { label: "Ставка в час" }),
    canTheory: bool(fd, "canTheory"),
    canDriving: bool(fd, "canDriving"),
  };
}

/** Optional login for the teacher: email + password create/refresh a TEACHER account. */
async function loginFor(fd: FormData, name: string, existingUserId: string | null) {
  const email = str(fd, "email").toLowerCase();
  const password = str(fd, "password");
  if (!email) return existingUserId;
  if (password && password.length < 8) throw new UserError("Пароль — минимум 8 символов");

  if (existingUserId) {
    await prisma.user.update({
      where: { id: existingUserId },
      data: { email, name, ...(password ? { passwordHash: await bcrypt.hash(password, 12) } : {}) },
    });
    return existingUserId;
  }
  if (!password) throw new UserError("Укажите пароль для входа");
  const user = await prisma.user.create({ data: { email, name, role: "TEACHER", passwordHash: await bcrypt.hash(password, 12) } });
  return user.id;
}

export const createTeacher = formAction(async (fd) => {
  await requireRole("ADMIN");
  const data = teacherData(fd);
  const userId = await loginFor(fd, data.name, null);
  const t = await prisma.teacher.create({ data: { ...data, userId } });
  redirect(`/dashboard/teachers/${t.id}`);
});

export const updateTeacher = formAction(async (fd) => {
  await requireRole("ADMIN");
  const id = req(fd, "id", "id");
  const current = await prisma.teacher.findUniqueOrThrow({ where: { id } });
  const data = teacherData(fd);
  const userId = await loginFor(fd, data.name, current.userId);
  const active = bool(fd, "active");
  await scheduleTx(async (tx) => {
    await tx.teacher.update({ where: { id }, data: { ...data, userId, active } });
    // «Не работает» while trials are booked on them: hand those over first.
    if (!active && current.active) await assertTrialsCovered(tx, { teacherId: id });
  });
  refresh();
  return { message: "Сохранено" };
});

export const deleteTeacher = formAction(async (fd) => {
  await requireRole("ADMIN");
  const id = req(fd, "id", "id");
  const [groups, lessons] = await Promise.all([prisma.group.count({ where: { teacherId: id } }), prisma.lesson.count({ where: { teacherId: id } })]);
  if (groups || lessons) throw new UserError("У преподавателя есть группы или занятия. Снимите отметку «Работает», чтобы скрыть его.");
  const t = await prisma.teacher.delete({ where: { id } });
  if (t.userId) await prisma.user.delete({ where: { id: t.userId } });
  redirect("/dashboard/teachers");
});
