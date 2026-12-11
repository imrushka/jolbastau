import { prisma } from "@/lib/prisma";
import { route } from "@/lib/crm/api";
import { emit } from "@/lib/crm/bus";

/** «Не требует ответа»: a closed client's message needs nothing more, take the card out of «Неразобранное». */
export const POST = route<{ id: string }>(async (_req, _viewer, { id }) => {
  const done = await prisma.contact.updateMany({ where: { id, attentionAt: { not: null } }, data: { attentionAt: null, unread: 0 } });
  if (done.count) emit({ kind: "lead", contactId: id });
  return { ok: true };
});
