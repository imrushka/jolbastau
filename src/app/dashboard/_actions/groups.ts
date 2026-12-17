"use server";

import { redirect } from "next/navigation";
import { refresh } from "next/cache";
import { prisma } from "@/lib/prisma";
import { assertBranch, canManageBranch, requireRole } from "@/lib/lms/access";
import { withinBranchHours } from "@/lib/lms/availability";
import { assertBookable, scheduleTx } from "@/lib/lms/booking";
import { logChange, syncGroup, unplacedMinutes } from "@/lib/lms/course";
import { courseHours, planMinutes, plannedSlot, planProblems, THEORY_COURSE_MIN, type PlannedLesson } from "@/lib/lms/schedule";
import { conflictsBySlot } from "@/lib/lms/queries";
import { syncOverbookedTasks } from "@/lib/lms/tasks";
import { emit } from "@/lib/crm/bus";
import { leaveGroup, placeInGroup } from "@/lib/lms/group-place";
import { announceGroup } from "@/lib/lms/group-watch";
import { fmtDate, fmtHours, fmtRange } from "@/lib/lms/time";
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

const readLanguage = (fd: FormData): "RU" | "KK" | null => (["RU", "KK"] as const).find((l) => l === str(fd, "language")) ?? null;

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

  const language = readLanguage(fd);
  if (!language) throw new UserError("Выберите язык обучения группы");
  const plan = readPlan(fd);
  assertPlan(plan, THEORY_COURSE_MIN);
  const slots = plan.map(plannedSlot);

  const group = await scheduleTx(async (tx) => {
    await assertBookable({ branchId, slots, teacherId, roomId: room.id }, tx);
    const g = await tx.group.create({
      data: {
        name: "", branchId, teacherId, roomId: room.id, language,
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
  // Whoever waits for exactly such a group hears about it from their own manager.
  await announceGroup(group.id).catch((e) => console.error("[lms] announcing a new group failed", group.id, e));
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
  const language = readLanguage(fd);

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
    await tx.group.update({ where: { id: group.id }, data: { teacherId, roomId: room.id, ...(language ? { language } : {}) } });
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

/**
 * Branch manager adds a student to a group. A student sits in one group at a time, so
 * if they're in another group they are moved (when the viewer may manage that branch).
 */
export const addStudentToGroup = formAction(async (fd) => {
  const viewer = await requireRole("ADMIN", "BRANCH_MANAGER");
  const groupId = req(fd, "groupId", "Группа");
  const studentId = req(fd, "studentId", "Студент");
  const group = await prisma.group.findUniqueOrThrow({ where: { id: groupId }, select: { branchId: true } });
  assertBranch(viewer, group.branchId);
  // The people who run the branch decide whom to seat: the prepayment rule binds the sellers, not them.
  const placed = await scheduleTx((tx) => placeInGroup(tx, { groupId, studentId, authorId: viewer.id, mayMove: (branchId) => canManageBranch(viewer, branchId), needPrepaid: false }));
  for (const leadId of placed.leadIds) emit({ kind: "lead", leadId });
  refresh();
  return { message: placed.message };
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
