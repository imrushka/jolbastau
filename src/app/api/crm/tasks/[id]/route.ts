import { prisma } from "@/lib/prisma";
import { UserError } from "@/lib/lms/errors";
import { body, route } from "@/lib/crm/api";
import { emit } from "@/lib/crm/bus";
import { logEvent } from "@/lib/crm/leads";

type P = { id: string };

/** Complete (with an optional result) or reopen a follow-up. */
export const PATCH = route<P>(async (req, viewer, { id }) => {
  const b = await body<{ done?: boolean; result?: string }>(req);
  const task = await prisma.leadTask.findUnique({ where: { id } });
  if (!task) throw new UserError("Задача не найдена");
  const result = String(b.result ?? "").trim().slice(0, 1000) || null;
  await prisma.$transaction(async (tx) => {
    await tx.leadTask.update({ where: { id }, data: { doneAt: b.done ? new Date() : null, result: b.done ? result : null } });
    if (b.done) await logEvent(tx, task.leadId, "TASK_DONE", `Задача выполнена: ${task.text}${result ? ` — ${result}` : ""}`, viewer.id);
  });
  emit({ kind: "lead", leadId: task.leadId });
  return { ok: true };
});

export const DELETE = route<P>(async (_req, _viewer, { id }) => {
  const task = await prisma.leadTask.findUnique({ where: { id }, select: { leadId: true } });
  if (!task) return { ok: true };
  await prisma.leadTask.delete({ where: { id } });
  emit({ kind: "lead", leadId: task.leadId });
  return { ok: true };
});
