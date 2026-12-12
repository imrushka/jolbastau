"use server";

import { redirect } from "next/navigation";
import { refresh } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/lms/access";
import { getBalance } from "@/lib/lms/queries";
import { formAction, int, opt, req, UserError } from "./util";

function studentData(fd: FormData) {
  return { name: req(fd, "name", "Имя"), phone: opt(fd, "phone"), iin: opt(fd, "iin"), notes: opt(fd, "notes") };
}

export const createStudent = formAction(async (fd) => {
  await requireRole("ADMIN", "BRANCH_MANAGER", "SALES");
  const s = await prisma.student.create({ data: studentData(fd) });
  redirect(`/dashboard/students/${s.id}`);
});

export const updateStudent = formAction(async (fd) => {
  await requireRole("ADMIN", "BRANCH_MANAGER", "SALES");
  await prisma.student.update({ where: { id: req(fd, "id", "id") }, data: studentData(fd) });
  refresh();
  return { message: "Сохранено" };
});

export const deleteStudent = formAction(async (fd) => {
  await requireRole("ADMIN");
  await prisma.student.delete({ where: { id: req(fd, "id", "id") } });
  redirect("/dashboard/students");
});

export const createRefund = formAction(async (fd) => {
  const viewer = await requireRole("ADMIN", "BRANCH_MANAGER", "SALES");
  const studentId = req(fd, "studentId", "Студент");
  const theoryClasses = int(fd, "theoryClasses", { label: "Теория" });
  const drivingClasses = int(fd, "drivingClasses", { label: "Вождение" });
  if (!theoryClasses && !drivingClasses) throw new UserError("Укажите, сколько занятий вернуть");
  const b = await getBalance(studentId);
  if (theoryClasses > b.theory.available) throw new UserError(`Можно вернуть не больше ${Math.max(0, b.theory.available)} занятий теории (остальные уже прошли или запланированы)`);
  if (drivingClasses > b.driving.available) throw new UserError(`Можно вернуть не больше ${Math.max(0, b.driving.available)} занятий вождения`);
  await prisma.refund.create({
    data: { studentId, authorId: viewer.id, theoryClasses, drivingClasses, amount: int(fd, "amount", { label: "Сумма возврата" }), reason: opt(fd, "reason") },
  });
  refresh();
  return { message: "Возврат оформлен" };
});
