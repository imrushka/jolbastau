import { prisma } from "@/lib/prisma";
import { route } from "@/lib/crm/api";
import { mirrorMedia, serveFile } from "@/lib/crm/media";
import { siteUrl } from "@/lib/crm/settings";

/** A message's attachment, for signed-in staff only. */
export const GET = route<{ id: string }>(async (_req, _viewer, { id }) => {
  const msg = await prisma.message.findUnique({ where: { id }, select: { out: true, contentUri: true, mediaPath: true, fileName: true, isDeleted: true } });
  if (!msg || msg.isDeleted || (!msg.contentUri && !msg.mediaPath)) return new Response("not found", { status: 404 });
  const name = msg.fileName ?? "file";
  if (msg.out && msg.contentUri?.startsWith(`${siteUrl()}/m/`)) {
    const [token, file] = msg.contentUri.slice(`${siteUrl()}/m/`.length).split("/");
    const local = /^[0-9a-f]{32}$/.test(token ?? "") && file ? await serveFile(`out/${token}/${decodeURIComponent(file)}`, name) : null;
    if (local) return local;
  }
  const rel = msg.mediaPath ?? (await mirrorMedia(id));
  const local = rel ? await serveFile(rel, name) : null;
  if (local) return local;
  return msg.contentUri ? Response.redirect(msg.contentUri, 302) : new Response("not found", { status: 404 });
});
