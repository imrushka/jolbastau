"use server";

import { redirect, unstable_rethrow } from "next/navigation";
import { refresh } from "next/cache";
import { prisma } from "@/lib/prisma";
import { AccessError, assertBranch, canManageBranch, requireRole, type Viewer } from "@/lib/lms/access";
import { rosterCovers } from "@/lib/lms/availability";
import { assertBookable, scheduleTx } from "@/lib/lms/booking";
import { logChange, syncGroup, unplacedMinutes } from "@/lib/lms/course";
import { getBalance } from "@/lib/lms/queries";
import { MAX_LESSON_MIN, TRIAL_MINUTES, type Slot } from "@/lib/lms/schedule";
import { fmtDateTime, fmtHours, fmtRange, minutesBetween, parseLocal, SLOT_MIN } from "@/lib/lms/time";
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
    if (b.driving.available < minutesBetween(slot.startsAt, slot.endsAt)) throw new UserError("У студента не хватает оплаченных часов вождения");
    return tx.lesson.create({
      data: { type: "DRIVING", ...slot, branchId, teacherId: teacher.id, notes: opt(fd, "notes"), attendances: { create: { studentId } } },
    });
  });
  if (str(fd, "back") === "student") redirect(`/dashboard/students/${studentId}`);
  redirect(`/dashboard/lessons/${lesson.id}`);
});

async function loadEditable(viewer: Viewer, id: string) {
  const lesson = await prisma.lesson.findUniqueOrThrow({ where: { id }, include: { attendances: true } });
  const salesTrial = viewer.role === "SALES" && lesson.type === "TRIAL";
  if (!salesTrial && !canManageBranch(viewer, lesson.branchId)) throw new UserError("Это не ваш филиал");
  return lesson;
}

type Editable = Awaited<ReturnType<typeof loadEditable>>;

/**
 * The one way an existing lesson changes its time, length, room or teacher — used by the lesson
 * form and by dragging on the schedule, so both obey the same rules:
 *   • only a lesson that has not started, is not cancelled and has no attendance card;
 *   • the general booking check (grid, branch hours, room, teacher, every student);
 *   • a trial stays 30 minutes, in a trial room, with a teacher who is on the roster then;
 *   • a group lesson can only grow into hours of its course that are not on the schedule;
 *   • the change is written to the schedule log.
 */
async function reschedule(viewer: Viewer, lesson: Editable, to: { slot: Slot; teacherId: string | null; roomId: string | null; notes?: string | null }) {
  const now = new Date();
  if (lesson.status === "CANCELLED") throw new UserError("Занятие отменено — сначала верните его в расписание");
  if (lesson.cardSubmittedAt) throw new UserError("По занятию сдана карточка посещаемости — его нельзя менять");
  if (lesson.startsAt <= now) throw new UserError(lesson.endsAt <= now ? "Занятие уже прошло — его нельзя перенести" : "Занятие уже идёт — его нельзя перенести");
  if (to.slot.startsAt < now) throw new UserError("Нельзя перенести в прошлое");
  const minutes = minutesBetween(to.slot.startsAt, to.slot.endsAt);
  if (minutes > MAX_LESSON_MIN) throw new UserError(`Занятие не может быть длиннее ${MAX_LESSON_MIN / 60} часов`);
  if (lesson.type === "TRIAL" && minutes !== TRIAL_MINUTES) throw new UserError(`Пробное занятие длится ${TRIAL_MINUTES} минут`);
  if (!to.teacherId && lesson.type !== "THEORY") throw new UserError("Нужен преподаватель");
  if (lesson.type === "THEORY" && !to.roomId) throw new UserError("Групповому занятию нужна аудитория");

  await scheduleTx(async (tx) => {
    // Somebody else may have changed it while this page was open.
    const fresh = await tx.lesson.findUniqueOrThrow({ where: { id: lesson.id }, select: { startsAt: true, endsAt: true, roomId: true, status: true, cardSubmittedAt: true } });
    if (fresh.startsAt.getTime() !== lesson.startsAt.getTime() || fresh.endsAt.getTime() !== lesson.endsAt.getTime() || fresh.roomId !== lesson.roomId || fresh.status !== lesson.status || fresh.cardSubmittedAt) {
      throw new UserError("Это занятие только что изменил кто-то другой — расписание обновлено, попробуйте ещё раз");
    }
    await assertBookable(
      { branchId: lesson.branchId, slots: [to.slot], teacherId: to.teacherId, roomId: to.roomId, studentIds: lesson.attendances.map((a) => a.studentId), excludeLessonIds: [lesson.id] },
      tx,
    );
    if (lesson.type === "TRIAL") {
      const room = to.roomId ? await tx.room.findUnique({ where: { id: to.roomId }, select: { name: true, trialPriority: true } }) : null;
      if (!room) throw new UserError("Пробному занятию нужна аудитория");
      if (room.trialPriority === null) throw new UserError(`Аудитория «${room.name}» не для пробных занятий`);
      const roster = await tx.teacherAvailability.findMany({ where: { branchId: lesson.branchId, teacherId: to.teacherId! } });
      if (!rosterCovers(roster, to.teacherId!, to.slot)) throw new UserError("Преподаватель не работает по графику в это время");
    }
    if (lesson.groupId) {
      const grow = minutes - minutesBetween(lesson.startsAt, lesson.endsAt);
      const free = await unplacedMinutes(tx, lesson.groupId);
      if (grow > free) {
        throw new UserError(
          free < SLOT_MIN
            ? "Все часы курса уже стоят в расписании — чтобы удлинить это занятие, сначала сократите или отмените другое"
            : `В курсе не расставлено только ${fmtHours(free)} — занятие нельзя удлинить на ${fmtHours(grow)}`,
        );
      }
    }
    await tx.lesson.update({ where: { id: lesson.id }, data: { ...to.slot, teacherId: to.teacherId, roomId: to.roomId, ...(to.notes !== undefined ? { notes: to.notes } : {}) } });
    if (lesson.groupId) await syncGroup(tx, lesson.groupId);

    const what: string[] = [];
    if (to.slot.startsAt.getTime() !== lesson.startsAt.getTime() || to.slot.endsAt.getTime() !== lesson.endsAt.getTime()) what.push(`${fmtRange(lesson.startsAt, lesson.endsAt)} → ${fmtRange(to.slot.startsAt, to.slot.endsAt)}`);
    if (to.roomId !== lesson.roomId) {
      const names = new Map((await tx.room.findMany({ where: { id: { in: [lesson.roomId, to.roomId].filter((x): x is string => !!x) } }, select: { id: true, name: true } })).map((r) => [r.id, r.name]));
      what.push(`аудитория: ${names.get(lesson.roomId ?? "") ?? "—"} → ${names.get(to.roomId ?? "") ?? "—"}`);
    }
    if (to.teacherId !== lesson.teacherId) what.push("сменён преподаватель");
    if (what.length) await logChange(tx, { branchId: lesson.branchId, lessonId: lesson.id, groupId: lesson.groupId, authorId: viewer.id, summary: `Занятие перенесено: ${what.join("; ")}` });
  });
}

/** Reschedule a single upcoming lesson / change its teacher or room (the lesson page form). */
export const updateLesson = formAction(async (fd) => {
  const viewer = await requireRole("ADMIN", "BRANCH_MANAGER", "SALES");
  const lesson = await loadEditable(viewer, req(fd, "id", "id"));
  const duration = lesson.type === "TRIAL" ? TRIAL_MINUTES : int(fd, "durationMin", { min: 30, label: "Длительность" });
  await reschedule(viewer, lesson, { slot: slotFrom(fd, duration), teacherId: opt(fd, "teacherId"), roomId: opt(fd, "roomId"), notes: opt(fd, "notes") });
  refresh();
  return { message: "Сохранено" };
});

/**
 * Dragging on the schedule grid. The browser only says where the block was dropped; whether
 * that is allowed is decided here. `seen` is what the page showed, so a stale page can't
 * overwrite somebody else's change.
 */
export async function moveLesson(input: {
  id: string;
  /** New day and start, Almaty wall clock. */
  date: string;
  time: string;
  minutes: number;
  /** New room, or null for a lesson without a room. */
  roomId: string | null;
  seen: { startsAt: string; endsAt: string; roomId: string | null };
}): Promise<{ error?: string }> {
  try {
    const viewer = await requireRole("ADMIN", "BRANCH_MANAGER", "SALES");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(input.date)) || !/^\d{2}:\d{2}$/.test(String(input.time)) || !Number.isInteger(input.minutes) || input.minutes < 30) {
      throw new UserError("Не получилось понять, куда перенести занятие");
    }
    const lesson = await loadEditable(viewer, String(input.id));
    if (new Date(input.seen.startsAt).getTime() !== lesson.startsAt.getTime() || new Date(input.seen.endsAt).getTime() !== lesson.endsAt.getTime() || (input.seen.roomId ?? null) !== lesson.roomId) {
      throw new UserError("Это занятие только что изменил кто-то другой — расписание обновлено, попробуйте ещё раз");
    }
    const startsAt = parseLocal(input.date, input.time);
    await reschedule(viewer, lesson, { slot: { startsAt, endsAt: new Date(startsAt.getTime() + input.minutes * 60_000) }, teacherId: lesson.teacherId, roomId: input.roomId ? String(input.roomId) : null });
    return {};
  } catch (e) {
    unstable_rethrow(e);
    if (e instanceof UserError || e instanceof AccessError) return { error: e.message };
    console.error(e);
    return { error: "Что-то пошло не так. Попробуйте ещё раз." };
  } finally {
    refresh();
  }
}

export const setLessonStatus = formAction(async (fd) => {
  const viewer = await requireRole("ADMIN", "BRANCH_MANAGER", "SALES");
  const lesson = await loadEditable(viewer, req(fd, "id", "id"));
  if (lesson.cardSubmittedAt) throw new UserError("По занятию уже сдана карточка посещаемости — отменить нельзя");
  const status = str(fd, "status") === "CANCELLED" ? "CANCELLED" : "SCHEDULED";
  if (status === lesson.status) return null;
  await scheduleTx(async (tx) => {
    if (status === "SCHEDULED" && lesson.type === "TRIAL") {
      // A trial that was replaced, or whose client is booked again, stays in the past: one live trial per person.
      const next = await tx.lesson.findFirst({ where: { rescheduledFromId: lesson.id }, select: { startsAt: true } });
      if (next) throw new UserError(`Этот пробный перенесён на ${fmtDateTime(next.startsAt)} — вернуть его нельзя, работайте с новой записью`);
      const live = await tx.lesson.findFirst({
        where: { type: "TRIAL", status: "SCHEDULED", id: { not: lesson.id }, startsAt: { gt: new Date() }, attendances: { some: { studentId: { in: lesson.attendances.map((a) => a.studentId) } } } },
        select: { startsAt: true },
      });
      if (live) throw new UserError(`У клиента уже есть пробный ${fmtDateTime(live.startsAt)} — второй не нужен`);
    }
    if (status === "SCHEDULED") {
      // Restoring puts it back on the schedule — the slot must still be free…
      await assertBookable(
        { branchId: lesson.branchId, slots: [lesson], teacherId: lesson.teacherId, roomId: lesson.roomId, studentIds: lesson.attendances.map((a) => a.studentId), excludeLessonIds: [lesson.id] },
        tx,
      );
      // …and its hours must not have been given to other lessons of the course meanwhile.
      if (lesson.groupId) {
        const free = await unplacedMinutes(tx, lesson.groupId);
        const need = minutesBetween(lesson.startsAt, lesson.endsAt);
        if (need > free) throw new UserError(`Часы этого занятия уже расставлены по другим: в курсе свободно ${fmtHours(Math.max(0, free))}, нужно ${fmtHours(need)}`);
      }
    }
    await tx.lesson.update({ where: { id: lesson.id }, data: { status, ...(status === "SCHEDULED" ? { cancelReason: null } : {}) } });
    if (lesson.groupId) await syncGroup(tx, lesson.groupId);
    await logChange(tx, {
      branchId: lesson.branchId, lessonId: lesson.id, groupId: lesson.groupId, authorId: viewer.id,
      summary: status === "CANCELLED" ? `Занятие ${fmtRange(lesson.startsAt, lesson.endsAt)} отменено${lesson.groupId ? ` — ${fmtHours(minutesBetween(lesson.startsAt, lesson.endsAt))} вернулись в курс` : ""}` : `Занятие ${fmtRange(lesson.startsAt, lesson.endsAt)} возвращено в расписание`,
    });
  });
  refresh();
  return null;
});

export const deleteLesson = formAction(async (fd) => {
  const viewer = await requireRole("ADMIN", "BRANCH_MANAGER", "SALES");
  const lesson = await loadEditable(viewer, req(fd, "id", "id"));
  if (lesson.groupId) throw new UserError("Занятие группы нельзя удалить — отмените его");
  // Trials are kept for the history of the deal and for the statistics.
  if (lesson.type === "TRIAL") throw new UserError("Пробное занятие нельзя удалить — отмените его, запись останется в истории");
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
      if (studentId) await leadProgress(studentId, { kind: m.status === "PRESENT" ? "trialDone" : "trialMissed" }, viewer.id, lesson.leadId);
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
