"use server";

import { redirect } from "next/navigation";
import { refresh } from "next/cache";
import { prisma } from "@/lib/prisma";
import { assertBranch, canManageBranch, requireRole, type Viewer } from "@/lib/lms/access";
import { assertBookable, bookTrial, scheduleTx } from "@/lib/lms/booking";
import { getBalance } from "@/lib/lms/queries";
import { TRIAL_MINUTES } from "@/lib/lms/schedule";
import { fmtDateTime, parseLocal } from "@/lib/lms/time";
import { leadProgress } from "@/lib/crm/automation";
import { date, formAction, int, opt, req, str, time, UserError } from "./util";

function slotFrom(fd: FormData, durationMin: number) {
  const startsAt = parseLocal(date(fd, "date", "Дата"), time(fd, "time", "Время"));
  return { startsAt, endsAt: new Date(startsAt.getTime() + durationMin * 60_000) };
}

/** 1:1 driving lesson, reserves one paid driving class. */
export const createDrivingLesson = formAction(async (fd) => {
  const viewer = await requireRole("ADMIN", "BRANCH_MANAGER");
  const branchId = viewer.role === "BRANCH_MANAGER" ? viewer.branchId! : req(fd, "branchId", "Филиал");
  assertBranch(viewer, branchId);
  const studentId = req(fd, "studentId", "Студент");
  const teacher = await prisma.teacher.findUniqueOrThrow({ where: { id: req(fd, "teacherId", "Инструктор") } });
  if (!teacher.canDriving) throw new UserError(`${teacher.name} не ведёт вождение`);
  const slot = slotFrom(fd, int(fd, "durationMin", { min: 30, label: "Длительность" }));
  if (slot.startsAt < new Date()) throw new UserError("Нельзя записать на прошедшее время");

  const lesson = await scheduleTx(async (tx) => {
    await assertBookable({ branchId, slots: [slot], teacherId: teacher.id, studentIds: [studentId] }, tx);
    const b = await getBalance(studentId, tx);
    if (b.driving.available < 1) throw new UserError("У студента нет свободных оплаченных занятий вождения");
    return tx.lesson.create({
      data: { type: "DRIVING", ...slot, branchId, teacherId: teacher.id, notes: opt(fd, "notes"), attendances: { create: { studentId } } },
    });
  });
  if (str(fd, "back") === "student") redirect(`/dashboard/students/${studentId}`);
  redirect(`/dashboard/lessons/${lesson.id}`);
});

/** Manual trial booking — same rules as the (future) AmoCRM path, via bookTrial(). */
export const createTrial = formAction(async (fd) => {
  const viewer = await requireRole("ADMIN", "BRANCH_MANAGER", "SALES");
  const branchId = viewer.role === "BRANCH_MANAGER" ? viewer.branchId! : req(fd, "branchId", "Филиал");
  const trial = await bookTrial({
    branchId,
    startsAt: parseLocal(date(fd, "date", "Дата"), time(fd, "time", "Время")),
    teacherId: opt(fd, "teacherId"),
    studentId: opt(fd, "studentId"),
    newStudent: { name: str(fd, "newName"), phone: opt(fd, "newPhone") },
    notes: opt(fd, "notes"),
  });
  const booked = await prisma.attendance.findFirst({ where: { lessonId: trial.id }, select: { studentId: true } });
  if (booked) await leadProgress(booked.studentId, { kind: "trialBooked", when: fmtDateTime(trial.startsAt) }, viewer.id);
  refresh();
  return { message: "Пробное занятие записано" };
});

async function loadEditable(viewer: Viewer, id: string) {
  const lesson = await prisma.lesson.findUniqueOrThrow({ where: { id }, include: { attendances: true } });
  const salesTrial = viewer.role === "SALES" && lesson.type === "TRIAL";
  if (!salesTrial && !canManageBranch(viewer, lesson.branchId)) throw new UserError("Это не ваш филиал");
  return lesson;
}

/** Reschedule a single upcoming lesson / change its teacher or room. */
export const updateLesson = formAction(async (fd) => {
  const viewer = await requireRole("ADMIN", "BRANCH_MANAGER", "SALES");
  const lesson = await loadEditable(viewer, req(fd, "id", "id"));
  if (lesson.endsAt <= new Date()) throw new UserError("Занятие уже прошло — его нельзя перенести");
  const duration = lesson.type === "TRIAL" ? TRIAL_MINUTES : int(fd, "durationMin", { min: 30, label: "Длительность" });
  const slot = slotFrom(fd, duration);
  if (slot.startsAt < new Date()) throw new UserError("Нельзя перенести в прошлое");
  const teacherId = opt(fd, "teacherId");
  if (!teacherId && lesson.type !== "THEORY") throw new UserError("Нужен преподаватель");
  const roomId = opt(fd, "roomId");
  if (lesson.type === "THEORY" && !roomId) throw new UserError("Групповому занятию нужна аудитория");

  await scheduleTx(async (tx) => {
    await assertBookable(
      { branchId: lesson.branchId, slots: [slot], teacherId, roomId, studentIds: lesson.attendances.map((a) => a.studentId), excludeLessonIds: [lesson.id] },
      tx,
    );
    await tx.lesson.update({ where: { id: lesson.id }, data: { ...slot, teacherId, roomId, notes: opt(fd, "notes") } });
  });
  refresh();
  return { message: "Сохранено" };
});

export const setLessonStatus = formAction(async (fd) => {
  const viewer = await requireRole("ADMIN", "BRANCH_MANAGER", "SALES");
  const lesson = await loadEditable(viewer, req(fd, "id", "id"));
  if (lesson.cardSubmittedAt) throw new UserError("По занятию уже сдана карточка посещаемости — отменить нельзя");
  const status = str(fd, "status") === "CANCELLED" ? "CANCELLED" : "SCHEDULED";
  await scheduleTx(async (tx) => {
    if (status === "SCHEDULED") {
      // Restoring puts it back on the schedule — the slot must still be free.
      await assertBookable(
        { branchId: lesson.branchId, slots: [lesson], teacherId: lesson.teacherId, roomId: lesson.roomId, studentIds: lesson.attendances.map((a) => a.studentId), excludeLessonIds: [lesson.id] },
        tx,
      );
    }
    await tx.lesson.update({ where: { id: lesson.id }, data: { status } });
  });
  refresh();
  return null;
});

export const deleteLesson = formAction(async (fd) => {
  const viewer = await requireRole("ADMIN", "BRANCH_MANAGER", "SALES");
  const lesson = await loadEditable(viewer, req(fd, "id", "id"));
  if (lesson.groupId) throw new UserError("Занятие группы нельзя удалить — отмените его");
  if (lesson.cardSubmittedAt) throw new UserError("Занятие проведено — удалить нельзя");
  await prisma.lesson.delete({ where: { id: lesson.id } });
  redirect("/dashboard/schedule");
});

/**
 * Attendance card. Opens once the lesson has ended. Every student must be marked present
 * or absent. Submitting makes the lesson "conducted": the assigned teacher is paid for its
 * duration at their current rate (snapshotted), and students' classes are deducted.
 * Names of students who were in the room but not on the card become branch manager tasks.
 */
export const submitCard = formAction(async (fd) => {
  const viewer = await requireRole("ADMIN", "BRANCH_MANAGER", "TEACHER");
  const lesson = await prisma.lesson.findUniqueOrThrow({
    where: { id: req(fd, "lessonId", "Занятие") },
    include: { attendances: { include: { student: true } }, teacher: true, group: true },
  });
  const own = viewer.role === "TEACHER" && viewer.teacherId === lesson.teacherId;
  if (!own && !canManageBranch(viewer, lesson.branchId)) throw new UserError("Это не ваше занятие");
  if (lesson.endsAt > new Date()) throw new UserError("Карточка откроется после окончания занятия");
  if (lesson.status === "CANCELLED") throw new UserError("Занятие отменено");
  if (!lesson.teacher) throw new UserError("На занятие не назначен преподаватель — сначала назначьте его");

  const marks = lesson.attendances.map((a) => {
    const v = str(fd, `att_${a.id}`);
    if (v !== "PRESENT" && v !== "ABSENT") throw new UserError(`Отметьте, был ли ${a.student.name}`);
    return { id: a.id, status: v as "PRESENT" | "ABSENT" };
  });
  const missing = str(fd, "missing")
    .split("\n")
    .map((s) => s.trim())
    .filter(Boolean);
  if (marks.length === 0 && missing.length === 0) throw new UserError("На занятии нет студентов — добавьте того, кто был");

  const minutes = Math.round((lesson.endsAt.getTime() - lesson.startsAt.getTime()) / 60_000);
  const when = fmtDateTime(lesson.startsAt);
  await prisma.$transaction(async (tx) => {
    for (const m of marks) await tx.attendance.update({ where: { id: m.id }, data: { status: m.status } });
    await tx.lesson.update({
      where: { id: lesson.id },
      data: lesson.cardSubmittedAt
        ? { cardSubmittedById: viewer.id } // later edits keep the original pay snapshot
        : { cardSubmittedAt: new Date(), cardSubmittedById: viewer.id, paidMinutes: minutes, paidRate: lesson.teacher!.hourlyRate },
    });
    for (const name of missing) {
      await tx.task.create({
        data: {
          kind: "MISSING_STUDENT",
          title: `Добавить студента: ${name}`,
          body: `${lesson.teacher!.name} отметил(а), что ${name} был(а) на занятии ${lesson.group ? `«${lesson.group.name}» ` : ""}${when}, но его/её нет в системе на этом занятии. Найдите или создайте студента, проверьте оплату и добавьте в группу/занятие.`,
          branchId: lesson.branchId,
          lessonId: lesson.id,
          groupId: lesson.groupId,
          authorId: viewer.id,
        },
      });
    }
  });
  if (lesson.type === "TRIAL" && !lesson.cardSubmittedAt) {
    for (const m of marks) {
      const studentId = lesson.attendances.find((a) => a.id === m.id)?.studentId;
      if (studentId) await leadProgress(studentId, { kind: m.status === "PRESENT" ? "trialDone" : "trialMissed" }, viewer.id);
    }
  }
  refresh();
  return { message: missing.length ? `Карточка сдана. Менеджеру филиала отправлено задач: ${missing.length}` : "Карточка сдана" };
});

/** Branch manager fixes a card: puts a student onto a past lesson (e.g. after a task). */
export const addStudentToLesson = formAction(async (fd) => {
  const viewer = await requireRole("ADMIN", "BRANCH_MANAGER");
  const lesson = await prisma.lesson.findUniqueOrThrow({ where: { id: req(fd, "lessonId", "Занятие") } });
  assertBranch(viewer, lesson.branchId);
  const studentId = req(fd, "studentId", "Студент");
  if (lesson.type !== "THEORY") throw new UserError("Добавлять можно только в групповое занятие");
  const room = lesson.roomId ? await prisma.room.findUnique({ where: { id: lesson.roomId } }) : null;
  const count = await prisma.attendance.count({ where: { lessonId: lesson.id } });
  if (room && count >= room.capacity) throw new UserError(`Аудитория вмещает ${room.capacity}`);
  const ended = lesson.endsAt <= new Date();
  await scheduleTx(async (tx) => {
    if (!ended) await assertBookable({ branchId: lesson.branchId, slots: [lesson], studentIds: [studentId], excludeLessonIds: [lesson.id] }, tx);
    await tx.attendance.create({ data: { lessonId: lesson.id, studentId, status: ended ? "PRESENT" : "EXPECTED" } });
  });
  refresh();
  return { message: "Студент добавлен на занятие" };
});
