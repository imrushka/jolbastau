import { route } from "@/lib/crm/api";
import { subscribe } from "@/lib/crm/bus";

export const dynamic = "force-dynamic";

/** Live updates (Server-Sent Events): tells open tabs what changed so they re-fetch it at once. */
export const GET = route(async (req) => {
  const enc = new TextEncoder();
  let cleanup = () => {};
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const send = (s: string) => { try { controller.enqueue(enc.encode(s)); } catch { cleanup(); } };
      send("retry: 2000\n\n");
      const unsubscribe = subscribe((e) => send(`data: ${JSON.stringify(e)}\n\n`));
      const ping = setInterval(() => send(": ping\n\n"), 20_000);
      cleanup = () => { unsubscribe(); clearInterval(ping); cleanup = () => {}; };
      req.signal.addEventListener("abort", () => { cleanup(); try { controller.close(); } catch { /* already closed */ } });
    },
    cancel() { cleanup(); },
  });
  return new Response(stream, {
    headers: { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-cache, no-transform", "X-Accel-Buffering": "no", Connection: "keep-alive" },
  });
});
