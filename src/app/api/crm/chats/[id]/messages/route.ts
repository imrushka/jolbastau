import { body, route } from "@/lib/crm/api";
import { queueMessage } from "@/lib/crm/outbound";
import { getMessages } from "@/lib/crm/queries";

type P = { id: string };

export const GET = route<P>(async (req, _viewer, { id }) => getMessages(id, new URL(req.url).searchParams.get("before")));

/** Send a message. Answers when Wazzup has accepted it, refused it, or a retry is scheduled. */
export const POST = route<P>(async (req, viewer, { id }) => {
  const b = await body<{ id?: string; text?: string; contentUri?: string; fileName?: string; type?: string }>(req);
  await queueMessage({ id: String(b.id ?? ""), contactId: id, authorId: viewer.id, text: b.text, contentUri: b.contentUri, fileName: b.fileName, type: b.type });
  return { ok: true };
});
