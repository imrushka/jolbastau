"use server";

import { redirect } from "next/navigation";
import { refresh } from "next/cache";
import { prisma } from "@/lib/prisma";
import { assertBranch, canManageBranch, requireRole } from "@/lib/lms/access";
import { withinBranchHours } from "@/lib/lms/availability";
import { assertBookable, scheduleTx } from "@/lib/lms/booking";
import { logChange, syncGroup, unplacedMinutes } from "@/lib/lms/course";
import { courseHours, planMinutes, plannedSlot, planProblems, THEORY_COURSE_MIN, type PlannedLesson } from "@/lib/lms/schedule";
import { conflictMessage, conflictsBySlot, findConflicts, getBalance, type Db } from "@/lib/lms/queries";
import { syncOverbookedTasks } from "@/lib/lms/tasks";
import { orderState } from "@/lib/lms/pricing";
import { fmtDate, fmtHours, fmtMoney, fmtRange, minutesBetween, SLOT_MIN, todayLocal } from "@/lib/lms/time";
import { date, formAction, int, opt, req, str, time, UserError } from "./util";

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

/** The lessons a form sends: a JSON list of { date, startTime, minutes }, returned in time order. */
function readPlan(fd: FormData): PlannedLesson[] {
  let raw: unknown;
  try {
    raw = JSON.parse(str(fd, "lessons") || "[]");
  } catch {
    throw new UserError("Расписание не прочиталось — обновите страницу");
  }
  if (!Array.isArray(raw) || raw.length > 200) throw new UserError("Слишком много занятий");
  const plan = raw.map((r) => ({ date: String(r?.date ?? ""), startTime: String(r?.startTime ?? ""), minutes: Number(r?.minutes) }));
  return plan.sort((a, b) => `${a.date} ${a.startTime}`.localeCompare(`${b.date} ${b.startTime}`));
}

/** Throws the first problem of a plan (grid, own overlaps, course budget, the past). */
function assertPlan(plan: PlannedLesson[], budgetMinutes: number) {
  const problems = planProblems(plan, budgetMinutes);
  if (problems.length) throw new UserError(problems[0]);
  if (plannedSlot(plan[0]).startsAt < new Date()) throw new UserError("Занятия должны быть в будущем");
}

export interface PlanCheck {
  /** Problems of the plan as a whole. */
  general: string[];
  /** Per lesson, in the order sent: why it can't be booked (empty = fine). */
  lessons: string[][];
}

/**
 * Dry run for the schedule builder: the same checks as saving (branch hours, room, teacher,
 * students of the group), but nothing is written. The form shows the result next to each lesson.
 */
export async function checkPlan(input: { branchId?: string; groupId?: string; roomId?: string; teacherId?: string; lessons: PlannedLesson[] }): Promise<PlanCheck> {
  const viewer = await requireRole("ADMIN", "BRANCH_MANAGER");
  const plan = (Array.isArray(input.lessons) ? input.lessons : []).slice(0, 200).map((l) => ({ date: String(l?.date ?? ""), startTime: String(l?.startTime ?? ""), minutes: Number(l?.minutes) }));
  const empty = plan.map(() => [] as string[]);
  const group = input.groupId ? await prisma.group.findUnique({ where: { id: input.groupId }, include: { lessons: true, memberships: { where: { leftAt: null } } } }) : null;
  const branchId = group?.branchId ?? (viewer.role === "BRANCH_MANAGER" ? viewer.branchId : input.branchId);
  if (!branchId) return { general: ["Выберите филиал"], lessons: empty };
  assertBranch(viewer, branchId);
  const now = new Date();
  const replaced = group ? group.lessons.filter((l) => replaceable(l, now)).map((l) => l.id) : [];
  const budget = group ? courseHours(group.totalMinutes, group.lessons.filter((l) => !replaced.includes(l.id))).unplaced : THEORY_COURSE_MIN;
  const general = planProblems(plan, budget);
  if (general.some((g) => /^Занятие \d+:/.test(g)) || plan.length === 0) return { general, lessons: empty };

  const branch = await prisma.branch.findUniqueOrThrow({ where: { id: branchId } });
  const slots = plan.map(plannedSlot);
  const clashes = await conflictsBySlot({
    slots,
    roomId: group ? group.roomId : input.roomId || null,
    teacherId: group ? group.teacherId : input.teacherId || null,
    studentIds: group?.memberships.map((m) => m.studentId),
    excludeLessonIds: replaced,
  });
  return {
    general,
    lessons: slots.map((s, i) => [
      ...(s.startsAt < now ? ["уже в прошлом"] : []),
      ...(withinBranchHours(branch, s) ? [] : [`вне рабочего времени филиала (${branch.opensAt}–${branch.closesAt})`]),
      ...clashes[i],
    ]),
  };
}

/** A lesson that a re-plan may throw away: not started yet and no attendance card. */
const replaceable = (l: { startsAt: Date; cardSubmittedAt: Date | null }, now: Date) => l.startsAt > now && !l.cardSubmittedAt;

export const createGroup = formAction(async (fd) => {
  const viewer = await requireRole("ADMIN", "BRANCH_MANAGER");
  const branchId = viewer.role === "BRANCH_MANAGER" ? viewer.branchId! : req(fd, "branchId", "Филиал");
  assertBranch(viewer, branchId);
  const { room, teacherId } = await loadRoomTeacher(fd, branchId);

  const plan = readPlan(fd);
  assertPlan(plan, THEORY_COURSE_MIN);
  const slots = plan.map(plannedSlot);

  const group = await scheduleTx(async (tx) => {
    await assertBookable({ branchId, slots, teacherId, roomId: room.id }, tx);
    const g = await tx.group.create({
      data: {
        name: "", branchId, teacherId, roomId: room.id,
        totalMinutes: THEORY_COURSE_MIN, firstLessonAt: slots[0].startsAt, durationMin: plan[0].minutes, weekdays: [], lessonCount: plan.length,
      },
    });
    // The system names groups itself: the next number, never reused, so two groups cannot share a name.
    await tx.group.update({ where: { id: g.id }, data: { name: `Группа ${g.number}` } });
    await tx.lesson.createMany({
      data: slots.map((s) => ({ type: "THEORY" as const, startsAt: s.startsAt, endsAt: s.endsAt, branchId, roomId: room.id, teacherId, groupId: g.id })),
    });
    await syncGroup(tx, g.id);
    await logChange(tx, { branchId, groupId: g.id, authorId: viewer.id, summary: `Группа создана: ${plan.length} занятий, ${fmtHours(planMinutes(plan))} из ${fmtHours(THEORY_COURSE_MIN)}` });
    return g;
  });
  redirect(`/dashboard/groups/${group.id}`);
});

/** One more lesson from the hours of the course that are not on the schedule yet. */
export const addGroupLesson = formAction(async (fd) => {
  const viewer = await requireRole("ADMIN", "BRANCH_MANAGER");
  const groupId = req(fd, "groupId", "Группа");
  const lesson: PlannedLesson = { date: date(fd, "date", "Дата"), startTime: time(fd, "time", "Начало"), minutes: int(fd, "minutes", { min: 30, label: "Длительность" }) };

  await scheduleTx(async (tx) => {
    const group = await tx.group.findUniqueOrThrow({ where: { id: groupId }, include: { memberships: { where: { leftAt: null } } } });
    assertBranch(viewer, group.branchId);
    assertPlan([lesson], await unplacedMinutes(tx, group.id));
    const slot = plannedSlot(lesson);
    const studentIds = group.memberships.map((m) => m.studentId);
    await assertBookable({ branchId: group.branchId, slots: [slot], teacherId: group.teacherId, roomId: group.roomId, studentIds }, tx);
    const created = await tx.lesson.create({
      data: { type: "THEORY", ...slot, branchId: group.branchId, roomId: group.roomId, teacherId: group.teacherId, groupId: group.id, attendances: { create: studentIds.map((studentId) => ({ studentId })) } },
    });
    await syncGroup(tx, group.id);
    await logChange(tx, { branchId: group.branchId, groupId: group.id, lessonId: created.id, authorId: viewer.id, summary: `Добавлено занятие ${fmtRange(slot.startsAt, slot.endsAt)} (${fmtHours(lesson.minutes)})` });
  });
  refresh();
  return { message: "Занятие добавлено" };
});

/**
 * Re-plan what is left of the course: every lesson that has not started (and has no card) is
 * replaced by the new list. Conducted and past lessons stay; their hours are not available.
 */
export const replanGroup = formAction(async (fd) => {
  const viewer = await requireRole("ADMIN", "BRANCH_MANAGER");
  const groupId = req(fd, "groupId", "Группа");
  const plan = readPlan(fd);

  await scheduleTx(async (tx) => {
    const group = await tx.group.findUniqueOrThrow({ where: { id: groupId }, include: { lessons: true, memberships: { where: { leftAt: null } } } });
    assertBranch(viewer, group.branchId);
    const now = new Date();
    const old = group.lessons.filter((l) => replaceable(l, now));
    const budget = courseHours(group.totalMinutes, group.lessons.filter((l) => !replaceable(l, now))).unplaced;
    assertPlan(plan, budget);
    const slots = plan.map(plannedSlot);
    const studentIds = group.memberships.map((m) => m.studentId);
    await assertBookable({ branchId: group.branchId, slots, teacherId: group.teacherId, roomId: group.roomId, studentIds, excludeLessonIds: old.map((l) => l.id) }, tx);

    await tx.lesson.deleteMany({ where: { id: { in: old.map((l) => l.id) } } });
    for (const s of slots) {
      await tx.lesson.create({
        data: { type: "THEORY", ...s, branchId: group.branchId, roomId: group.roomId, teacherId: group.teacherId, groupId: group.id, attendances: { create: studentIds.map((studentId) => ({ studentId })) } },
      });
    }
    await syncGroup(tx, group.id);
    await logChange(tx, {
      branchId: group.branchId, groupId: group.id, authorId: viewer.id,
      summary: `Оставшиеся занятия перестроены: было ${old.filter((l) => l.status === "SCHEDULED").length}, стало ${plan.length} (${fmtHours(planMinutes(plan))} из оставшихся ${fmtHours(budget)}), с ${fmtDate(slots[0].startsAt)}`,
    });
  });
  redirect(`/dashboard/groups/${groupId}`);
});

/** Assign/replace the teacher, or move the remaining lessons to another room. The name is the system's. */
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
    await tx.group.update({ where: { id: group.id }, data: { teacherId, roomId: room.id } });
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
      throw new UserError(`Студент сейчас в «${current.group.name}» другого филиала — его должен убрать менеджер того филиала`);
    }

    const now = new Date();
    const balance = await getBalance(studentId, tx);
    // Moving frees up the old group's future lessons, so count their hours back in.
    const freedLessons = current
      ? await tx.lesson.findMany({
          where: { groupId: current.groupId, startsAt: { gt: now }, status: "SCHEDULED", attendances: { some: { studentId, status: { not: "EXCUSED" } } } },
          select: { startsAt: true, endsAt: true },
        })
      : [];
    const available = balance.theory.available + freedLessons.reduce((n, l) => n + minutesBetween(l.startsAt, l.endsAt), 0);
    if (available < SLOT_MIN) throw new UserError(`У ${student.name} нет оплаченных часов теории. Сначала оформите продажу.`);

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
    const ahead = future.reduce((n, l) => n + minutesBetween(l.startsAt, l.endsAt), 0);
    const short = ahead > available ? ` Внимание: оплачено ${fmtHours(available)}, а в группе впереди ${fmtHours(ahead)}.` : "";
    // A seat is taken with a debt still open: nothing is blocked, but the promised day has to fit the start of the group.
    const startDay = todayLocal(group.firstLessonAt);
    const owing = (await tx.sale.findMany({ where: { studentId, cancelledAt: null, theoryFormat: "OFFLINE" }, select: { amount: true, cancelledAt: true, dueDay: true, payments: { select: { amount: true, cancelledAt: true } } } }))
      .map((s) => ({ due: orderState(s).due, dueDay: s.dueDay })).filter((s) => s.due > 0);
    const debt = owing.reduce((n, s) => n + s.due, 0);
    const late = owing.some((s) => !s.dueDay || s.dueDay > startDay);
    const owes = debt > 0
      ? ` Долг ${fmtMoney(debt)}: ${startDay <= todayLocal() ? "группа уже идёт — договоритесь об оплате" : late ? `доплата нужна до начала группы (${fmtDate(group.firstLessonAt)}) — перенесите день доплаты в заказе` : `обещал доплатить до начала группы (${fmtDate(group.firstLessonAt)})`}.`
      : "";
    return `${group.name}: записан(а) ${student.name}.${moved}${short}${owes}`;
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
