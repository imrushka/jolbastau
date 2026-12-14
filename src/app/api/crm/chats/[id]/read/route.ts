import { prisma } from "@/lib/prisma";
import { route } from "@/lib/crm/api";
import { emit } from "@/lib/crm/bus";

/**
 * The manager has the chat open: clear its unread counter.
 *
 * The main administrator looks into chats to supervise, not to answer: opening a deal that is not
 * their own (somebody else's, or nobody's yet) leaves the counter alone, so the person who works
 * with the client still sees what is new. `?force=1` is the administrator's own «прочитано».
 */
export const POST = route<{ id: string }>(async (req, viewer, { id }) => {
  const q = new URL(req.url).searchParams;
  if (viewer.role === "ADMIN" && q.get("force") !== "1") {
    const leadId = q.get("lead");
    const lead = leadId ? await prisma.lead.findFirst({ where: { id: leadId, contactId: id }, select: { responsibleId: true } }) : null;
    if (!lead || lead.responsibleId !== viewer.id) return { ok: true, kept: true };
  }
  const done = await prisma.contact.updateMany({ where: { id, unread: { gt: 0 } }, data: { unread: 0 } });
  if (done.count) emit({ kind: "lead", contactId: id });
  return { ok: true };
});
