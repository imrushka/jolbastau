"use server";

import { redirect } from "next/navigation";
import { refresh } from "next/cache";
import { prisma } from "@/lib/prisma";
import { assertBranch, canManageBranch, requireRole, type Viewer } from "@/lib/lms/access";
import { conflictMessage, findConflicts, getBalance } from "@/lib/lms/queries";
import { parseLocal } from "@/lib/lms/time";
import { TRIAL_MINUTES } from "@/lib/lms/schedule";
import { date, formAction, int, opt, req, str, time, UserError } from "./util";

function slotFrom(fd: FormData, durationMin: number) {
  const startsAt = parseLocal(date(fd, "date", "Дата"), time(fd, "time", "Время"));
  return { startsAt, endsAt: new Date(startsAt.getTime() + durationMin * 60_000) };
}

async function checkRoom(roomId: string | null, branchId: string) {
  if (!roomId) return;
  const room = await prisma.room.findUniqueOrThrow({ where: { id: roomId } });
  if (room.branchId !== branchId) throw new UserError("Аудитория из другого филиала");
}

/** 1:1 driving lesson, uses one paid driving class. */
export const createDrivingLesson = formAction(async (fd) => {
  const viewer = await requireRole("ADMIN", "BRANCH_MANAGER");
  const branchId = viewer.role === "BRANCH_MANAGER" ? viewer.branchId! : req(fd, "branchId", "Филиал");
  assertBranch(viewer, branchId);
  const studentId = req(fd, "studentId", "Студент");
  const teacher = await prisma.teacher.findUniqueOrThrow({ where: { id: req(fd, "teacherId", "Преподаватель") } });
  if (!teacher.canDriving) throw new UserError(`${teacher.name} не ведёт вождение`);
  const slot = slotFrom(fd, int(fd, "durationMin", { min: 15, label: "Длительность" }));

  const b = await getBalance(studentId);
  if (b.driving.available < 1) throw new UserError("У студента нет свободных оплаченных занятий вождения");

  const conflicts = await findConflicts({ slots: [slot], teacherId: teacher.id, studentIds: [studentId] });
  if (conflicts.length) throw new UserError(conflictMessage(conflicts));

  const lesson = await prisma.lesson.create({
    data: { type: "DRIVING", ...slot, branchId, teacherId: teacher.id, notes: opt(fd, "notes"), attendances: { create: { studentId } } },
  });
  if (str(fd, "back") === "student") redirect(`/dashboard/students/${studentId}`);
  redirect(`/dashboard/lessons/${lesson.id}`);
});

/** 30-minute trial class, one teacher and one (often brand-new) student. */
export const createTrial = formAction(async (fd) => {
  const viewer = await requireRole("ADMIN", "BRANCH_MANAGER", "SALES");
  const branchId = viewer.role === "BRANCH_MANAGER" ? viewer.branchId! : req(fd, "branchId", "Филиал");
  const teacherId = req(fd, "teacherId", "Преподаватель");
  const roomId = opt(fd, "roomId");
  await checkRoom(roomId, branchId);
  const slot = slotFrom(fd, TRIAL_MINUTES);

  let studentId = str(fd, "studentId");
  const conflicts = await findConflicts({ slots: [slot], teacherId, roomId, studentIds: studentId ? [studentId] : [] });
  if (conflicts.length) throw new UserError(conflictMessage(conflicts));

  if (!studentId) {
    const name = str(fd, "newName");
    if (!name) throw new UserError("Выберите студента или введите имя нового");
    studentId = (await prisma.student.create({ data: { name, phone: opt(fd, "newPhone") } })).id;
  }
  await prisma.lesson.create({
    data: { type: "TRIAL", ...slot, branchId, roomId, teacherId, notes: opt(fd, "notes"), attendances: { create: { studentId } } },
  });
  refresh();
  return { message: "Пробное занятие записано" };
});

async function loadEditable(viewer: Viewer, id: string) {
  const lesson = await prisma.lesson.findUniqueOrThrow({ where: { id }, include: { attendances: true } });
  const salesTrial = viewer.role === "SALES" && lesson.type === "TRIAL";
  if (!salesTrial && !canManageBranch(viewer, lesson.branchId)) throw new UserError("Это не ваш филиал");
  return lesson;
}

/** Reschedule a single lesson / change its teacher or room. */
export const updateLesson = formAction(async (fd) => {
  const viewer = await requireRole("ADMIN", "BRANCH_MANAGER", "SALES");
  const lesson = await loadEditable(viewer, req(fd, "id", "id"));
  const duration = lesson.type === "TRIAL" ? TRIAL_MINUTES : int(fd, "durationMin", { min: 15, label: "Длительность" });
  const slot = slotFrom(fd, duration);
  const teacherId = req(fd, "teacherId", "Преподаватель");
  const roomId = opt(fd, "roomId");
  await checkRoom(roomId, lesson.branchId);
  if (lesson.groupId && !roomId) throw new UserError("Групповому занятию нужна аудитория");

  const conflicts = await findConflicts({
    slots: [slot],
    teacherId,
    roomId,
    studentIds: lesson.attendances.map((a) => a.studentId),
    excludeLessonIds: [lesson.id],
  });
  if (conflicts.length) throw new UserError(conflictMessage(conflicts));

  await prisma.lesson.update({ where: { id: lesson.id }, data: { ...slot, teacherId, roomId, notes: opt(fd, "notes") } });
  refresh();
  return { message: "Сохранено" };
});

export const setLessonStatus = formAction(async (fd) => {
  const viewer = await requireRole("ADMIN", "BRANCH_MANAGER", "SALES");
  const lesson = await loadEditable(viewer, req(fd, "id", "id"));
  const status = str(fd, "status") === "CANCELLED" ? "CANCELLED" : "SCHEDULED";
  await prisma.lesson.update({ where: { id: lesson.id }, data: { status } });
  refresh();
  return null;
});

export const deleteLesson = formAction(async (fd) => {
  const viewer = await requireRole("ADMIN", "BRANCH_MANAGER", "SALES");
  const lesson = await loadEditable(viewer, req(fd, "id", "id"));
  if (lesson.groupId) throw new UserError("Занятие группы нельзя удалить — отмените его");
  await prisma.lesson.delete({ where: { id: lesson.id } });
  redirect("/dashboard/schedule");
});

export const setAttendance = formAction(async (fd) => {
  const viewer = await requireRole("ADMIN", "BRANCH_MANAGER", "SALES", "TEACHER");
  const a = await prisma.attendance.findUniqueOrThrow({ where: { id: req(fd, "id", "id") }, include: { lesson: true } });
  const own = viewer.role === "TEACHER" && viewer.teacherId === a.lesson.teacherId;
  const salesTrial = viewer.role === "SALES" && a.lesson.type === "TRIAL";
  if (!own && !salesTrial && !canManageBranch(viewer, a.lesson.branchId)) throw new UserError("Недостаточно прав");
  const status = str(fd, "status");
  if (!["EXPECTED", "PRESENT", "ABSENT", "EXCUSED"].includes(status)) throw new UserError("Неверный статус");
  await prisma.attendance.update({ where: { id: a.id }, data: { status: status as "EXPECTED" | "PRESENT" | "ABSENT" | "EXCUSED" } });
  refresh();
  return null;
});
