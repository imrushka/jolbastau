import { prisma } from "@/lib/prisma";
import { UserError } from "@/lib/lms/errors";
import { body, route } from "@/lib/crm/api";
import { emit } from "@/lib/crm/bus";

export const POST = route<{ id: string }>(async (req, viewer, { id }) => {
  const text = String((await body<{ text?: string }>(req)).text ?? "").trim();
  if (!text) throw new UserError("Пустое примечание");
  if (!(await prisma.lead.findUnique({ where: { id }, select: { id: true } }))) throw new UserError("Сделка не найдена");
  await prisma.leadEvent.create({ data: { leadId: id, kind: "NOTE", text: text.slice(0, 5000), authorId: viewer.id } });
  emit({ kind: "lead", leadId: id });
  return { ok: true };
});
