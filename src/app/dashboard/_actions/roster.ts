"use server";

import { refresh } from "next/cache";
import { prisma } from "@/lib/prisma";
import { assertBranch, isShared, requireRole } from "@/lib/lms/access";
import { scheduleTx } from "@/lib/lms/booking";
import { logChange } from "@/lib/lms/course";
import type { Db } from "@/lib/lms/queries";
import { assertTrialsCovered } from "@/lib/lms/trials";
import { SLOT_MIN, timeToMinutes, WEEKDAY_SHORT } from "@/lib/lms/time";
import { formAction, ints, req, str, time, UserError } from "./util";

/** Teachers of a branch in priority order, renumbered 1, 2, 3… */
async function saveOrder(tx: Db, branchId: string, teacherIds: string[]) {
  for (const [i, teacherId] of teacherIds.entries()) await tx.teacherBranch.update({ where: { teacherId_branchId: { teacherId, branchId } }, data: { priority: i + 1 } });
}

const orderOf = (tx: Db, branchId: string) =>
  tx.teacherBranch.findMany({ where: { branchId }, orderBy: [{ priority: "asc" }, { createdAt: "asc" }], select: { teacherId: true } }).then((r) => r.map((x) => x.teacherId));

/** The teacher starts working at the branch (last in the priority order). */
async function join(tx: Db, teacherId: string, branchId: string) {
  if (await tx.teacherBranch.findUnique({ where: { teacherId_branchId: { teacherId, branchId } } })) return false;
  const last = await tx.teacherBranch.aggregate({ where: { branchId }, _max: { priority: true } });
  await tx.teacherBranch.create({ data: { teacherId, branchId, priority: (last._max.priority ?? 0) + 1 } });
  return true;
}

export const addTeacherToBranch = formAction(async (fd) => {
  const viewer = await requireRole("ADMIN", "BRANCH_MANAGER");
  const branchId = req(fd, "branchId", "Филиал");
  assertBranch(viewer, branchId);
  const teacher = await prisma.teacher.findUniqueOrThrow({ where: { id: req(fd, "teacherId", "Преподаватель") } });
  if (!teacher.active) throw new UserError(`${teacher.name} отмечен(а) как «не работает»`);
  if (isShared(await prisma.branch.findUniqueOrThrow({ where: { id: branchId } }))) throw new UserError("У этого филиала нет графика");
  await prisma.$transaction(async (tx) => {
    if (await join(tx, teacher.id, branchId)) await logChange(tx, { branchId, authorId: viewer.id, summary: `График: ${teacher.name} добавлен(а) в филиал` });
  });
  refresh();
  return { message: `${teacher.name} теперь в филиале — задайте дни и часы` };
});

/** Off the branch roster, together with the windows there. Refused while trials are booked on them. */
export const removeTeacherFromBranch = formAction(async (fd) => {
  const viewer = await requireRole("ADMIN", "BRANCH_MANAGER");
  const branchId = req(fd, "branchId", "Филиал");
  assertBranch(viewer, branchId);
  const teacher = await prisma.teacher.findUniqueOrThrow({ where: { id: req(fd, "teacherId", "Преподаватель") } });
  await scheduleTx(async (tx) => {
    await tx.teacherAvailability.deleteMany({ where: { teacherId: teacher.id, branchId } });
    await tx.teacherBranch.deleteMany({ where: { teacherId: teacher.id, branchId } });
    await saveOrder(tx, branchId, await orderOf(tx, branchId));
    await assertTrialsCovered(tx, { branchId });
    await logChange(tx, { branchId, authorId: viewer.id, summary: `График: ${teacher.name} убран(а) из филиала` });
  });
  refresh();
  return { message: `${teacher.name} больше не в графике филиала` };
});

/** One step up or down in the order that decides who gets a trial first. */
export const moveTeacherPriority = formAction(async (fd) => {
  const viewer = await requireRole("ADMIN", "BRANCH_MANAGER");
  const branchId = req(fd, "branchId", "Филиал");
  assertBranch(viewer, branchId);
  const teacherId = req(fd, "teacherId", "Преподаватель");
  const up = str(fd, "what") === "up";
  await prisma.$transaction(async (tx) => {
    const ids = await orderOf(tx, branchId);
    const i = ids.indexOf(teacherId);
    const j = up ? i - 1 : i + 1;
    if (i === -1 || j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    await saveOrder(tx, branchId, ids);
  });
  refresh();
  return null;
});

/** Adds weekly roster windows (one per chosen weekday) for a teacher at a branch. */
export const addAvailability = formAction(async (fd) => {
  const viewer = await requireRole("ADMIN", "BRANCH_MANAGER");
  const teacherId = req(fd, "teacherId", "Преподаватель");
  const branchId = req(fd, "branchId", "Филиал");
  assertBranch(viewer, branchId);
  const startTime = time(fd, "startTime", "С");
  const endTime = time(fd, "endTime", "До");
  const s = timeToMinutes(startTime);
  const e = timeToMinutes(endTime);
  if (s % SLOT_MIN || e % SLOT_MIN) throw new UserError("Время — с шагом 30 минут (:00 или :30)");
  if (e <= s) throw new UserError("«До» должно быть позже «С»");
  const weekdays = [...new Set(ints(fd, "weekdays").filter((d) => d >= 1 && d <= 7))];
  if (!weekdays.length) throw new UserError("Выберите дни");

  const [branch, teacher] = await Promise.all([prisma.branch.findUniqueOrThrow({ where: { id: branchId } }), prisma.teacher.findUniqueOrThrow({ where: { id: teacherId } })]);
  if (isShared(branch)) throw new UserError("У этого филиала нет графика");
  if (s < timeToMinutes(branch.opensAt) || e > timeToMinutes(branch.closesAt)) throw new UserError(`Филиал работает ${branch.opensAt}–${branch.closesAt}`);
  const closed = weekdays.filter((d) => !branch.workDays.includes(d));
  if (closed.length) throw new UserError(`Филиал не работает: ${closed.map((d) => WEEKDAY_SHORT[d - 1]).join(", ")}`);

  let replaced = 0;
  await scheduleTx(async (tx) => {
    // A person is in one place at a time: windows may not overlap. Hours of this branch on the same day are replaced by the new ones.
    const existing = await tx.teacherAvailability.findMany({ where: { teacherId, weekday: { in: weekdays } }, include: { branch: { select: { name: true } } } });
    const clashes = existing.filter((w) => timeToMinutes(w.startTime) < e && s < timeToMinutes(w.endTime));
    const foreign = clashes.find((w) => w.branchId !== branchId);
    if (foreign) throw new UserError(`${WEEKDAY_SHORT[foreign.weekday - 1]} ${foreign.startTime}–${foreign.endTime} уже занято графиком в филиале «${foreign.branch.name}» — человек не может быть в двух местах`);
    await join(tx, teacherId, branchId);
    if (clashes.length) await tx.teacherAvailability.deleteMany({ where: { id: { in: clashes.map((w) => w.id) } } });
    await tx.teacherAvailability.createMany({ data: weekdays.map((weekday) => ({ teacherId, branchId, weekday, startTime, endTime })) });
    // Shorter hours may leave a booked trial without its teacher.
    if (clashes.length) await assertTrialsCovered(tx, { teacherId, branchId });
    replaced = clashes.length;
    await logChange(tx, { branchId, authorId: viewer.id, summary: `График: ${teacher.name} — ${weekdays.map((d) => WEEKDAY_SHORT[d - 1]).join(", ")} ${startTime}–${endTime}${clashes.length ? " (прежние часы заменены)" : ""}` });
  });
  refresh();
  return { message: replaced ? "Часы заменены" : "График обновлён" };
});

/** Changes the hours of one window. Refused while a booked trial would be left outside it. */
export const updateAvailability = formAction(async (fd) => {
  const viewer = await requireRole("ADMIN", "BRANCH_MANAGER");
  const w = await prisma.teacherAvailability.findUniqueOrThrow({ where: { id: req(fd, "id", "id") }, include: { teacher: { select: { name: true } }, branch: true } });
  assertBranch(viewer, w.branchId);
  const startTime = time(fd, "startTime", "С");
  const endTime = time(fd, "endTime", "До");
  const s = timeToMinutes(startTime);
  const e = timeToMinutes(endTime);
  if (s % SLOT_MIN || e % SLOT_MIN) throw new UserError("Время — с шагом 30 минут (:00 или :30)");
  if (e <= s) throw new UserError("«До» должно быть позже «С»");
  if (s < timeToMinutes(w.branch.opensAt) || e > timeToMinutes(w.branch.closesAt)) throw new UserError(`Филиал работает ${w.branch.opensAt}–${w.branch.closesAt}`);
  if (startTime === w.startTime && endTime === w.endTime) return null;
  await scheduleTx(async (tx) => {
    const others = await tx.teacherAvailability.findMany({ where: { teacherId: w.teacherId, weekday: w.weekday, id: { not: w.id } }, include: { branch: { select: { name: true } } } });
    const clash = others.find((o) => timeToMinutes(o.startTime) < e && s < timeToMinutes(o.endTime));
    if (clash) throw new UserError(`${WEEKDAY_SHORT[clash.weekday - 1]} ${clash.startTime}–${clash.endTime} уже занято графиком${clash.branchId === w.branchId ? "" : ` в филиале «${clash.branch.name}»`} — окна не должны пересекаться`);
    await tx.teacherAvailability.update({ where: { id: w.id }, data: { startTime, endTime } });
    await assertTrialsCovered(tx, { teacherId: w.teacherId, branchId: w.branchId });
    await logChange(tx, { branchId: w.branchId, authorId: viewer.id, summary: `График: ${w.teacher.name} — ${WEEKDAY_SHORT[w.weekday - 1]} ${w.startTime}–${w.endTime} → ${startTime}–${endTime}` });
  });
  refresh();
  return null;
});

/** Removes one window. Refused while a booked trial depends on it. */
export const deleteAvailability = formAction(async (fd) => {
  const viewer = await requireRole("ADMIN", "BRANCH_MANAGER");
  const w = await prisma.teacherAvailability.findUniqueOrThrow({ where: { id: req(fd, "id", "id") }, include: { teacher: { select: { name: true } } } });
  assertBranch(viewer, w.branchId);
  await scheduleTx(async (tx) => {
    await tx.teacherAvailability.delete({ where: { id: w.id } });
    await assertTrialsCovered(tx, { teacherId: w.teacherId, branchId: w.branchId });
    await logChange(tx, { branchId: w.branchId, authorId: viewer.id, summary: `График: у ${w.teacher.name} убрано окно ${WEEKDAY_SHORT[w.weekday - 1]} ${w.startTime}–${w.endTime}` });
  });
  refresh();
  return null;
});
