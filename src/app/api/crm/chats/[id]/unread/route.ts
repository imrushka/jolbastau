import { prisma } from "@/lib/prisma";
import { route } from "@/lib/crm/api";
import { emit } from "@/lib/crm/bus";

/** «Отметить непрочитанным»: the chat is flagged again for whoever works with the client. Opening it clears the flag. */
export const POST = route<{ id: string }>(async (_req, _viewer, { id }) => {
  const done = await prisma.contact.updateMany({ where: { id, unread: 0 }, data: { unread: 1 } });
  if (done.count) emit({ kind: "lead", contactId: id });
  return { ok: true };
});
