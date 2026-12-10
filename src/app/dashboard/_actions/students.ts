"use server";

import { redirect } from "next/navigation";
import { refresh } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/lms/access";
import { getBalance } from "@/lib/lms/queries";
import { leadProgress } from "@/lib/crm/automation";
import { bool, formAction, int, opt, req, str, UserError } from "./util";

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

/** Picks an existing student or creates one from the "new student" fields of the form. */
async function resolveStudent(fd: FormData): Promise<string> {
  const id = str(fd, "studentId");
  if (id) return id;
  const name = str(fd, "newName");
  if (!name) throw new UserError("Выберите студента или введите имя нового");
  const s = await prisma.student.create({ data: { name, phone: opt(fd, "newPhone") } });
  return s.id;
}

export const createSale = formAction(async (fd) => {
  const viewer = await requireRole("ADMIN", "BRANCH_MANAGER", "SALES");
  const theoryClasses = int(fd, "theoryClasses", { label: "Теория, занятий" });
  const drivingClasses = int(fd, "drivingClasses", { label: "Вождение, занятий" });
  const spravka = bool(fd, "spravka");
  const pddSubscription = bool(fd, "pddSubscription");
  if (!theoryClasses && !drivingClasses && !spravka && !pddSubscription) throw new UserError("Продажа пустая — добавьте хотя бы одну позицию");
  const amount = int(fd, "amount", { label: "Сумма" });
  const managerId = viewer.role === "ADMIN" ? opt(fd, "managerId") ?? viewer.id : viewer.id;
  const branchId = viewer.role === "BRANCH_MANAGER" ? viewer.branchId : opt(fd, "branchId");

  const studentId = await resolveStudent(fd);
  await prisma.sale.create({
    data: { studentId, managerId, branchId, theoryClasses, drivingClasses, spravka, pddSubscription, amount, note: opt(fd, "note") },
  });
  await leadProgress(studentId, { kind: "sold", amount }, viewer.id);
  redirect(`/dashboard/students/${studentId}`);
});

export const deleteSale = formAction(async (fd) => {
  await requireRole("ADMIN");
  await prisma.sale.delete({ where: { id: req(fd, "id", "id") } });
  refresh();
  return null;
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
