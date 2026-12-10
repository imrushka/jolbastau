import { route } from "@/lib/crm/api";
import { getChats } from "@/lib/crm/queries";

export const GET = route(async (req) => {
  const p = new URL(req.url).searchParams;
  return getChats(p.get("q") ?? "", Math.max(0, Number(p.get("skip")) || 0), p.get("unread") === "1");
});
