import { prisma } from "@/lib/prisma";
import { UserError } from "@/lib/lms/errors";
import { route } from "@/lib/crm/api";
import { getSettings } from "@/lib/crm/settings";
import { chatWindowUrl, upsertUsers, WazzupError } from "@/lib/crm/wazzup";

/** A one-time link to Wazzup's chat window for this client: the conversation as Wazzup stores it, older messages included. */
export const POST = route<{ id: string }>(async (_req, viewer, { id }) => {
  const contact = await prisma.contact.findUnique({ where: { id }, select: { name: true, chatType: true, chatId: true } });
  if (!contact) throw new UserError("Чат не найден");
  const { apiKey, channelId } = await getSettings();
  if (!apiKey) throw new UserError("Wazzup ещё не подключён — откройте настройки раздела «Лиды»");
  const user = { id: viewer.id, name: (viewer.name ?? viewer.email ?? "Сотрудник").slice(0, 150) };
  // Wazzup only opens the window for a user it knows; staff added after the connection are registered here.
  await upsertUsers(apiKey, [user]).catch(() => {});
  try {
    return { url: await chatWindowUrl(apiKey, user, { ...contact, channelId }) };
  } catch (e) {
    if (e instanceof WazzupError) throw new UserError(`Wazzup не открыл переписку (${e.code}). Попробуйте ещё раз чуть позже.`);
    throw e;
  }
});
