import { prisma } from "@/lib/prisma";
import { UserError } from "@/lib/lms/errors";
import { body, route } from "@/lib/crm/api";
import { emit } from "@/lib/crm/bus";

export const POST = route<{ id: string }>(async (req, viewer, { id }) => {
  const b = await body<{ text?: string; dueAt?: string }>(req);
  const dueAt = new Date(String(b.dueAt ?? ""));
  if (Number.isNaN(dueAt.getTime())) throw new UserError("Укажите дату и время задачи");
  if (!(await prisma.lead.findUnique({ where: { id }, select: { id: true } }))) throw new UserError("Сделка не найдена");
  await prisma.leadTask.create({ data: { leadId: id, text: String(b.text ?? "").trim().slice(0, 1000) || "Связаться с клиентом", dueAt, assigneeId: viewer.id } });
  emit({ kind: "lead", leadId: id });
  return { ok: true };
});
