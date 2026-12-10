import { canSee, getViewer, AccessError, type Viewer } from "@/lib/lms/access";
import { UserError } from "@/lib/lms/errors";
import { startWorker } from "./worker";

type Handler<P> = (req: Request, viewer: Viewer, params: P) => Promise<unknown>;

/** Wraps a CRM API handler: signed-in staff with access to «Лиды» only, same-site writes only, JSON errors. */
export function route<P = Record<string, never>>(fn: Handler<P>) {
  return async (req: Request, ctx: { params: Promise<P> }): Promise<Response> => {
    try {
      const viewer = await getViewer();
      if (!viewer) return Response.json({ error: "Сессия истекла — войдите заново" }, { status: 401 });
      if (!canSee(viewer, "leads")) return Response.json({ error: "Недостаточно прав" }, { status: 403 });
      if (req.method !== "GET") {
        const origin = req.headers.get("origin");
        const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
        if (origin && host && new URL(origin).host !== host) return Response.json({ error: "Запрос с чужого сайта" }, { status: 403 });
      }
      startWorker();
      const out = await fn(req, viewer, await ctx.params);
      return out instanceof Response ? out : Response.json(out ?? { ok: true });
    } catch (e) {
      if (e instanceof UserError || e instanceof AccessError) return Response.json({ error: e.message }, { status: 400 });
      console.error("[crm] api error", req.method, new URL(req.url).pathname, e);
      return Response.json({ error: "Что-то пошло не так. Попробуйте ещё раз." }, { status: 500 });
    }
  };
}

export async function body<T = Record<string, unknown>>(req: Request): Promise<T> {
  try {
    return (await req.json()) as T;
  } catch {
    throw new UserError("Неверный запрос");
  }
}
