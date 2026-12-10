import { prisma } from "@/lib/prisma";
import { route } from "@/lib/crm/api";
import { emit } from "@/lib/crm/bus";

/** The manager has the chat open: clear its unread counter. */
export const POST = route<{ id: string }>(async (_req, _viewer, { id }) => {
  const done = await prisma.contact.updateMany({ where: { id, unread: { gt: 0 } }, data: { unread: 0 } });
  if (done.count) emit({ kind: "lead", contactId: id });
  return { ok: true };
});
