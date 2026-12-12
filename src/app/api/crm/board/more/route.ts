import { route } from "@/lib/crm/api";
import { PAGE_LEADS, stageLeads, toCard, withTrials } from "@/lib/crm/queries";

/** Next page of one column of the board. */
export const GET = route(async (req) => {
  const p = new URL(req.url).searchParams;
  const rows = await stageLeads(p.get("stageId") ?? "", p.get("q") ?? "", Math.max(0, Number(p.get("skip")) || 0));
  return { leads: await withTrials(rows.slice(0, PAGE_LEADS).map(toCard)), hasMore: rows.length > PAGE_LEADS };
});
