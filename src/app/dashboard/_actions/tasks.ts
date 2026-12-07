"use server";

import { refresh } from "next/cache";
import { prisma } from "@/lib/prisma";
import { assertBranch, requireRole } from "@/lib/lms/access";
import { formAction, opt, req, str, UserError } from "./util";

const STATUSES = ["NEW", "IN_PROGRESS", "DONE"] as const;

export const setTaskStatus = formAction(async (fd) => {
  const viewer = await requireRole("ADMIN", "BRANCH_MANAGER");
  const task = await prisma.task.findUniqueOrThrow({ where: { id: req(fd, "id", "id") } });
  if (task.branchId) assertBranch(viewer, task.branchId);
  const status = str(fd, "status") as (typeof STATUSES)[number];
  if (!STATUSES.includes(status)) throw new UserError("Неверный статус");
  await prisma.task.update({ where: { id: task.id }, data: { status, completedAt: status === "DONE" ? new Date() : null } });
  refresh();
  return null;
});

export const createTask = formAction(async (fd) => {
  const viewer = await requireRole("ADMIN", "BRANCH_MANAGER");
  const branchId = viewer.role === "BRANCH_MANAGER" ? viewer.branchId : opt(fd, "branchId");
  if (branchId) assertBranch(viewer, branchId);
  await prisma.task.create({ data: { title: req(fd, "title", "Задача"), body: opt(fd, "body"), branchId, authorId: viewer.id } });
  refresh();
  return { message: "Задача добавлена" };
});
