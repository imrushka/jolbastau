"use server";

import { redirect } from "next/navigation";
import { refresh } from "next/cache";
import { prisma } from "@/lib/prisma";
import { assertBranch, canManageBranch, requireRole } from "@/lib/lms/access";
import { generateGroupSlots } from "@/lib/lms/schedule";
import { conflictMessage, findConflicts, getBalance } from "@/lib/lms/queries";
import { timeToMinutes } from "@/lib/lms/time";
import { date, formAction, int, ints, req, time, UserError } from "./util";

async function loadRoomTeacher(fd: FormData, branchId: string) {
  const roomId = req(fd, "roomId", "Аудитория");
  const teacherId = req(fd, "teacherId", "Преподаватель");
  const [room, teacher] = await Promise.all([
    prisma.room.findUniqueOrThrow({ where: { id: roomId } }),
    prisma.teacher.findUniqueOrThrow({ where: { id: teacherId } }),
  ]);
  if (room.branchId !== branchId) throw new UserError("Аудитория из другого филиала");
  if (!teacher.canTheory) throw new UserError(`${teacher.name} не ведёт теорию`);
  return { room, teacher };
}

export const createGroup = formAction(async (fd) => {
  const viewer = await requireRole("ADMIN", "BRANCH_MANAGER");
  const branchId = viewer.role === "BRANCH_MANAGER" ? viewer.branchId! : req(fd, "branchId", "Филиал");
  assertBranch(viewer, branchId);
  const { room, teacher } = await loadRoomTeacher(fd, branchId);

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

  const conflicts = await findConflicts({ slots, teacherId: teacher.id, roomId: room.id });
  if (conflicts.length) throw new UserError(`Пересечения в расписании: ${conflictMessage(conflicts)}`);

  const group = await prisma.$transaction(async (tx) => {
    const g = await tx.group.create({
      data: {
        name: req(fd, "name", "Название"),
        branchId,
        teacherId: teacher.id,
        roomId: room.id,
        firstLessonAt: slots[0].startsAt,
        durationMin,
        weekdays,
        lessonCount,
      },
    });
    await tx.lesson.createMany({
      data: slots.map((s, i) => ({
        type: "THEORY" as const,
        startsAt: s.startsAt,
        endsAt: s.endsAt,
        branchId,
        roomId: room.id,
        teacherId: teacher.id,
        groupId: g.id,
        number: i + 1,
      })),
    });
    return g;
  });
  redirect(`/dashboard/groups/${group.id}`);
});

/** Rename, or hand the remaining lessons to another teacher/room. */
export const updateGroup = formAction(async (fd) => {
  const viewer = await requireRole("ADMIN", "BRANCH_MANAGER");
  const group = await prisma.group.findUniqueOrThrow({ where: { id: req(fd, "id", "id") } });
  assertBranch(viewer, group.branchId);
  const { room, teacher } = await loadRoomTeacher(fd, group.branchId);

  const active = await prisma.groupMembership.count({ where: { groupId: group.id, leftAt: null } });
  if (active > room.capacity) throw new UserError(`В группе ${active} студентов, а аудитория вмещает ${room.capacity}`);

  const future = await prisma.lesson.findMany({
    where: { groupId: group.id, startsAt: { gt: new Date() }, status: "SCHEDULED" },
    select: { id: true, startsAt: true, endsAt: true },
  });
  const conflicts = await findConflicts({
    slots: future,
    teacherId: teacher.id !== group.teacherId ? teacher.id : undefined,
    roomId: room.id !== group.roomId ? room.id : undefined,
    excludeLessonIds: future.map((l) => l.id),
  });
  if (conflicts.length) throw new UserError(`Пересечения: ${conflictMessage(conflicts)}`);

  await prisma.$transaction([
    prisma.group.update({ where: { id: group.id }, data: { name: req(fd, "name", "Название"), teacherId: teacher.id, roomId: room.id } }),
    prisma.lesson.updateMany({ where: { id: { in: future.map((l) => l.id) } }, data: { teacherId: teacher.id, roomId: room.id } }),
  ]);
  refresh();
  return { message: "Сохранено. Будущие занятия обновлены." };
});

export const deleteGroup = formAction(async (fd) => {
  const viewer = await requireRole("ADMIN", "BRANCH_MANAGER");
  const group = await prisma.group.findUniqueOrThrow({ where: { id: req(fd, "id", "id") } });
  assertBranch(viewer, group.branchId);
  const past = await prisma.attendance.count({ where: { lesson: { groupId: group.id, endsAt: { lte: new Date() } } } });
  if (past) throw new UserError("В группе уже прошли занятия со студентами — удалить нельзя, иначе пропадёт история");
  await prisma.group.delete({ where: { id: group.id } });
  redirect("/dashboard/groups");
});

/** Ends the student's current membership and drops their future lessons in that group. */
async function leaveGroup(membershipId: string, groupId: string, studentId: string) {
  const now = new Date();
  await prisma.$transaction([
    prisma.groupMembership.update({ where: { id: membershipId }, data: { leftAt: now } }),
    prisma.attendance.deleteMany({ where: { studentId, lesson: { groupId, startsAt: { gt: now } } } }),
  ]);
}

/**
 * Branch manager adds a student to a group. A student sits in one group at a time, so
 * if they're in another group they are moved (when the viewer may manage that branch).
 */
export const addStudentToGroup = formAction(async (fd) => {
  const viewer = await requireRole("ADMIN", "BRANCH_MANAGER");
  const group = await prisma.group.findUniqueOrThrow({
    where: { id: req(fd, "groupId", "Группа") },
    include: { room: true, _count: { select: { memberships: { where: { leftAt: null } } } } },
  });
  assertBranch(viewer, group.branchId);
  const studentId = req(fd, "studentId", "Студент");
  const student = await prisma.student.findUniqueOrThrow({ where: { id: studentId } });

  const current = await prisma.groupMembership.findFirst({ where: { studentId, leftAt: null }, include: { group: true } });
  if (current?.groupId === group.id) throw new UserError("Студент уже в этой группе");
  if (group._count.memberships >= group.room.capacity) {
    throw new UserError(`Группа заполнена: аудитория «${group.room.name}» вмещает ${group.room.capacity}`);
  }

  const balance = await getBalance(studentId);
  // Moving frees up the old group's future lessons, so count them back in.
  const freed = current
    ? await prisma.attendance.count({ where: { studentId, status: { not: "EXCUSED" }, lesson: { groupId: current.groupId, startsAt: { gt: new Date() }, status: "SCHEDULED" } } })
    : 0;
  const available = balance.theory.available + freed;
  if (available < 1) throw new UserError(`У ${student.name} нет оплаченных занятий теории. Сначала оформите продажу.`);

  const future = await prisma.lesson.findMany({
    where: { groupId: group.id, startsAt: { gt: new Date() }, status: "SCHEDULED" },
    select: { id: true, startsAt: true, endsAt: true },
    orderBy: { startsAt: "asc" },
  });
  const clashes = await findConflicts({
    slots: future,
    studentIds: [studentId],
    excludeLessonIds: current ? (await prisma.lesson.findMany({ where: { groupId: current.groupId }, select: { id: true } })).map((l) => l.id) : [],
  });
  if (clashes.length) throw new UserError(`Пересечения: ${conflictMessage(clashes)}`);

  if (current) {
    if (!canManageBranch(viewer, current.group.branchId)) {
      throw new UserError(`Студент сейчас в группе «${current.group.name}» другого филиала — его должен убрать менеджер того филиала`);
    }
    await leaveGroup(current.id, current.groupId, studentId);
  }

  await prisma.$transaction([
    prisma.groupMembership.create({ data: { groupId: group.id, studentId } }),
    prisma.attendance.createMany({ data: future.map((l) => ({ lessonId: l.id, studentId })), skipDuplicates: true }),
  ]);
  refresh();

  const moved = current ? ` Переведён(а) из «${current.group.name}».` : "";
  const short = future.length > available ? ` Внимание: оплачено ${available}, а в группе осталось ${future.length} занятий.` : "";
  return { message: `В группу «${group.name}» записан(а): ${student.name}.${moved}${short}` };
});

export const removeStudentFromGroup = formAction(async (fd) => {
  const viewer = await requireRole("ADMIN", "BRANCH_MANAGER");
  const m = await prisma.groupMembership.findUniqueOrThrow({ where: { id: req(fd, "membershipId", "id") }, include: { group: true } });
  assertBranch(viewer, m.group.branchId);
  if (m.leftAt) return null;
  await leaveGroup(m.id, m.groupId, m.studentId);
  refresh();
  return null;
});
