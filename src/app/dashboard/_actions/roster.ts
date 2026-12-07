"use server";

import { refresh } from "next/cache";
import { prisma } from "@/lib/prisma";
import { assertBranch, requireRole } from "@/lib/lms/access";
import { SLOT_MIN, timeToMinutes } from "@/lib/lms/time";
import { formAction, ints, req, time, UserError } from "./util";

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
  const weekdays = ints(fd, "weekdays").filter((d) => d >= 1 && d <= 7);
  if (!weekdays.length) throw new UserError("Выберите дни");

  const branch = await prisma.branch.findUniqueOrThrow({ where: { id: branchId } });
  if (s < timeToMinutes(branch.opensAt) || e > timeToMinutes(branch.closesAt)) {
    throw new UserError(`Филиал работает ${branch.opensAt}–${branch.closesAt}`);
  }
  const existing = await prisma.teacherAvailability.findMany({ where: { teacherId, weekday: { in: weekdays } } });
  const clash = existing.find((w) => timeToMinutes(w.startTime) < e && s < timeToMinutes(w.endTime));
  if (clash) throw new UserError("Пересекается с уже добавленным окном в графике (возможно, в другом филиале)");

  await prisma.teacherAvailability.createMany({ data: weekdays.map((weekday) => ({ teacherId, branchId, weekday, startTime, endTime })) });
  refresh();
  return { message: "График обновлён" };
});

export const deleteAvailability = formAction(async (fd) => {
  const viewer = await requireRole("ADMIN", "BRANCH_MANAGER");
  const w = await prisma.teacherAvailability.findUniqueOrThrow({ where: { id: req(fd, "id", "id") } });
  assertBranch(viewer, w.branchId);
  await prisma.teacherAvailability.delete({ where: { id: w.id } });
  refresh();
  return null;
});
