import { prisma } from "@/lib/prisma";
import { sellBranchScope, type Viewer } from "./access";
import { parsePrices } from "./pricing";
import { fmtDate } from "./time";
import type { BranchPrices } from "@/app/dashboard/sales/order-fields";

/** Branches the viewer may sell in, each with its current price version (branches without prices are left out). */
export async function sellableBranches(viewer: Viewer): Promise<BranchPrices[]> {
  const rows = await prisma.branch.findMany({
    where: sellBranchScope(viewer),
    orderBy: [{ autodrom: "asc" }, { online: "asc" }, { name: "asc" }],
    include: { priceLists: { orderBy: { createdAt: "desc" }, take: 1 } },
  });
  return rows.filter((b) => b.priceLists.length).map((b) => ({
    id: b.id, name: b.name, online: b.online, autodrom: b.autodrom, workDays: b.workDays, maxDiscountPct: b.maxDiscountPct, prices: parsePrices(b.priceLists[0].data), since: fmtDate(b.priceLists[0].createdAt),
  }));
}
