"use server";

import { redirect } from "next/navigation";
import { refresh } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/lms/access";
import { getBalance } from "@/lib/lms/queries";
import { fmtHours, SLOT_MIN } from "@/lib/lms/time";
import { formAction, int, opt, req, str, UserError } from "./util";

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
  // The form speaks hours (halves allowed for theory); the books are kept in minutes.
  const theoryHours = Number(str(fd, "theoryHours").replace(",", ".") || 0);
  if (!Number.isFinite(theoryHours) || theoryHours < 0 || (theoryHours * 60) % SLOT_MIN !== 0) throw new UserError("Теория: укажите часы с шагом 0,5");
  const theoryMinutes = theoryHours * 60;
  const drivingClasses = int(fd, "drivingClasses", { label: "Вождение" });
  if (!theoryMinutes && !drivingClasses) throw new UserError("Укажите, сколько часов вернуть");
  const b = await getBalance(studentId);
  if (theoryMinutes > b.theory.available) throw new UserError(`Можно вернуть не больше ${fmtHours(Math.max(0, b.theory.available))} теории (остальные уже прошли или запланированы)`);
  if (drivingClasses * 60 > b.driving.available) throw new UserError(`Можно вернуть не больше ${fmtHours(Math.max(0, b.driving.available))} вождения`);
  await prisma.refund.create({
    data: { studentId, authorId: viewer.id, theoryMinutes, drivingClasses, amount: int(fd, "amount", { label: "Сумма возврата" }), reason: opt(fd, "reason") },
  });
  refresh();
  return { message: "Возврат оформлен" };
});
