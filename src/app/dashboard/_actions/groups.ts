"use server";

import { redirect } from "next/navigation";
import { refresh } from "next/cache";
import { prisma } from "@/lib/prisma";
import { assertBranch, canManageBranch, requireRole } from "@/lib/lms/access";
import { assertBookable, scheduleTx } from "@/lib/lms/booking";
import { generateGroupSlots } from "@/lib/lms/schedule";
import { conflictMessage, findConflicts, getBalance, type Db } from "@/lib/lms/queries";
import { syncOverbookedTasks } from "@/lib/lms/tasks";
import { timeToMinutes } from "@/lib/lms/time";
import { date, formAction, int, ints, opt, req, time, UserError } from "./util";

async function loadRoomTeacher(fd: FormData, branchId: string) {
  const roomId = req(fd, "roomId", "Аудитория");
  const teacherId = opt(fd, "teacherId");
  const room = await prisma.room.findUniqueOrThrow({ where: { id: roomId } });
  if (room.branchId !== branchId) throw new UserError("Аудитория из другого филиала");
  if (teacherId) {
    const teacher = await prisma.teacher.findUniqueOrThrow({ where: { id: teacherId } });
    if (!teacher.canTheory) throw new UserError(`${teacher.name} не ведёт теорию`);
  }
  return { room, teacherId };
}

export const createGroup = formAction(async (fd) => {
  const viewer = await requireRole("ADMIN", "BRANCH_MANAGER");
  const branchId = viewer.role === "BRANCH_MANAGER" ? viewer.branchId! : req(fd, "branchId", "Филиал");
  assertBranch(viewer, branchId);
  const { room, teacherId } = await loadRoomTeacher(fd, branchId);

  const firstDate = date(fd, "firstDate", "Дата первого занятия");
  const startTime = time(fd, "startTime", "Начало");
  const endTime = time(fd, "endTime", "Конец");
  const durationMin = timeToMinutes(endTime) - timeToMinutes(startTime);
  if (durationMin <= 0) throw new UserError("Конец занятия должен быть позже начала");
  const weekdays = ints(fd, "weekdays").filter((d) => d >= 1 && d <= 7);
  const lessonCount = int(fd, "lessonCount", { min: 1, label: "Количество занятий" });
  if (lessonCount > 200) throw new UserError("Слишком много занятий");

  let slots;
  try {
    slots = generateGroupSlots({ firstDate, startTime, durationMin, weekdays, lessonCount });
  } catch (e) {
    throw new UserError((e as Error).message);
  }
  if (slots[0].startsAt < new Date()) throw new UserError("Первое занятие должно быть в будущем");

  const group = await scheduleTx(async (tx) => {
    await assertBookable({ branchId, slots, teacherId, roomId: room.id }, tx);
    const g = await tx.group.create({
      data: { name: req(fd, "name", "Название"), branchId, teacherId, roomId: room.id, firstLessonAt: slots[0].startsAt, durationMin, weekdays, lessonCount },
    });
    await tx.lesson.createMany({
      data: slots.map((s, i) => ({
        type: "THEORY" as const,
        startsAt: s.startsAt,
        endsAt: s.endsAt,
        branchId,
        roomId: room.id,
        teacherId,
        groupId: g.id,
        number: i + 1,
      })),
    });
    return g;
  });
  redirect(`/dashboard/groups/${group.id}`);
});

/** Rename, assign/replace the teacher, or move the remaining lessons to another room. */
export const updateGroup = formAction(async (fd) => {
  const viewer = await requireRole("ADMIN", "BRANCH_MANAGER");
  const group = await prisma.group.findUniqueOrThrow({ where: { id: req(fd, "id", "id") } });
  assertBranch(viewer, group.branchId);
  const { room, teacherId } = await loadRoomTeacher(fd, group.branchId);

  await scheduleTx(async (tx) => {
    const future = await tx.lesson.findMany({
      where: { groupId: group.id, startsAt: { gt: new Date() }, status: "SCHEDULED" },
      select: { id: true, startsAt: true, endsAt: true },
    });
    await assertBookable(
      {
        branchId: group.branchId,
        slots: future,
        teacherId: teacherId !== group.teacherId ? teacherId : null,
        roomId: room.id !== group.roomId ? room.id : null,
        excludeLessonIds: future.map((l) => l.id),
      },
      tx,
    );
    await tx.group.update({ where: { id: group.id }, data: { name: req(fd, "name", "Название"), teacherId, roomId: room.id } });
    await tx.lesson.updateMany({ where: { id: { in: future.map((l) => l.id) } }, data: { teacherId, roomId: room.id } });
    await syncOverbookedTasks(tx, { groupId: group.id }, viewer.id);
  });
  refresh();
  return { message: "Сохранено. Будущие занятия обновлены." };
});

export const deleteGroup = formAction(async (fd) => {
  const viewer = await requireRole("ADMIN", "BRANCH_MANAGER");
  const group = await prisma.group.findUniqueOrThrow({ where: { id: req(fd, "id", "id") } });
  assertBranch(viewer, group.branchId);
  const conducted = await prisma.lesson.count({ where: { groupId: group.id, cardSubmittedAt: { not: null } } });
  if (conducted) throw new UserError("У группы есть проведённые занятия — удалить нельзя, иначе пропадёт история и зарплата");
  await prisma.group.delete({ where: { id: group.id } });
  redirect("/dashboard/groups");
});

/** Ends the student's current membership and drops their future lessons in that group. */
async function leaveGroup(db: Db, membershipId: string, groupId: string, studentId: string) {
  const now = new Date();
  await db.groupMembership.update({ where: { id: membershipId }, data: { leftAt: now } });
  await db.attendance.deleteMany({ where: { studentId, lesson: { groupId, startsAt: { gt: now } } } });
}

/**
 * Branch manager adds a student to a group. A student sits in one group at a time, so
 * if they're in another group they are moved (when the viewer may manage that branch).
 */
export const addStudentToGroup = formAction(async (fd) => {
  const viewer = await requireRole("ADMIN", "BRANCH_MANAGER");
  const groupId = req(fd, "groupId", "Группа");
  const studentId = req(fd, "studentId", "Студент");

  const result = await scheduleTx(async (tx) => {
    const group = await tx.group.findUniqueOrThrow({
      where: { id: groupId },
      include: { room: true, _count: { select: { memberships: { where: { leftAt: null } } } } },
    });
    assertBranch(viewer, group.branchId);
    const student = await tx.student.findUniqueOrThrow({ where: { id: studentId } });

    const current = await tx.groupMembership.findFirst({ where: { studentId, leftAt: null }, include: { group: true } });
    if (current?.groupId === group.id) throw new UserError("Студент уже в этой группе");
    if (group._count.memberships >= group.room.capacity) {
      throw new UserError(`Группа заполнена: аудитория «${group.room.name}» вмещает ${group.room.capacity}`);
    }
    if (current && !canManageBranch(viewer, current.group.branchId)) {
      throw new UserError(`Студент сейчас в группе «${current.group.name}» другого филиала — его должен убрать менеджер того филиала`);
    }

    const now = new Date();
    const balance = await getBalance(studentId, tx);
    // Moving frees up the old group's future lessons, so count them back in.
    const freed = current
      ? await tx.attendance.count({ where: { studentId, status: { not: "EXCUSED" }, lesson: { groupId: current.groupId, startsAt: { gt: now }, status: "SCHEDULED" } } })
      : 0;
    const available = balance.theory.available + freed;
    if (available < 1) throw new UserError(`У ${student.name} нет оплаченных занятий теории. Сначала оформите продажу.`);

    const future = await tx.lesson.findMany({
      where: { groupId: group.id, startsAt: { gt: now }, status: "SCHEDULED" },
      select: { id: true, startsAt: true, endsAt: true },
      orderBy: { startsAt: "asc" },
    });
    const oldLessons = current ? (await tx.lesson.findMany({ where: { groupId: current.groupId }, select: { id: true } })).map((l) => l.id) : [];
    const clashes = await findConflicts({ slots: future, studentIds: [studentId], excludeLessonIds: oldLessons }, tx);
    if (clashes.length) throw new UserError(`Пересечения: ${conflictMessage(clashes)}`);

    if (current) await leaveGroup(tx, current.id, current.groupId, studentId);
    await tx.groupMembership.create({ data: { groupId: group.id, studentId } });
    await tx.attendance.createMany({ data: future.map((l) => ({ lessonId: l.id, studentId })), skipDuplicates: true });

    const moved = current ? ` Переведён(а) из «${current.group.name}».` : "";
    const short = future.length > available ? ` Внимание: оплачено ${available}, а в группе осталось ${future.length} занятий.` : "";
    return `В группу «${group.name}» записан(а): ${student.name}.${moved}${short}`;
  });
  refresh();
  return { message: result };
});

export const removeStudentFromGroup = formAction(async (fd) => {
  const viewer = await requireRole("ADMIN", "BRANCH_MANAGER");
  const m = await prisma.groupMembership.findUniqueOrThrow({ where: { id: req(fd, "membershipId", "id") }, include: { group: true } });
  assertBranch(viewer, m.group.branchId);
  if (m.leftAt) return null;
  await prisma.$transaction((tx) => leaveGroup(tx, m.id, m.groupId, m.studentId));
  refresh();
  return null;
});
