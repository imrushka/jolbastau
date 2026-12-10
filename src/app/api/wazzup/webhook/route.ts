import { timingSafeEqual } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { getSettings } from "@/lib/crm/settings";
import { mirrorMedia } from "@/lib/crm/media";
import { processEvent, startWorker } from "@/lib/crm/worker";

export const dynamic = "force-dynamic";

function sameSecret(a: string, b: string): boolean {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/**
 * Wazzup calls this for every new message and status change.
 * The body is written to the database before anything else: once we answer 200,
 * the message can no longer be lost, even if processing fails or the server restarts.
 */
export async function POST(req: Request) {
  const { webhookSecret } = await getSettings();
  const key = new URL(req.url).searchParams.get("key") ?? "";
  if (!webhookSecret || !sameSecret(key, webhookSecret)) return new Response("forbidden", { status: 403 });

  let payload: Record<string, unknown>;
  try {
    payload = await req.json();
  } catch {
    return new Response("bad json", { status: 400 });
  }
  if (!payload || typeof payload !== "object" || payload.test === true) return Response.json({ ok: true });
  const relevant = ["messages", "statuses", "channelsUpdates"].some((k) => Array.isArray(payload[k]) && (payload[k] as unknown[]).length > 0);
  if (!relevant) return Response.json({ ok: true });

  startWorker();
  const event = await prisma.webhookEvent.create({ data: { payload: payload as object }, select: { id: true } });
  await processEvent(event.id); // never throws; failures stay in the table for the worker

  // Keep our own copy of files clients send (after answering, so Wazzup is not kept waiting).
  const ids = ((payload.messages as { messageId?: string; contentUri?: string; isEcho?: boolean }[] | undefined) ?? [])
    .filter((m) => m.contentUri && !m.isEcho && m.messageId).map((m) => m.messageId!);
  if (ids.length) {
    void prisma.message.findMany({ where: { wazzupId: { in: ids } }, select: { id: true } })
      .then((rows) => Promise.all(rows.map((r) => mirrorMedia(r.id))))
      .catch(() => {});
  }
  return Response.json({ ok: true });
}
