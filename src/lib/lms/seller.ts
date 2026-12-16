/**
 * Two people stand behind an order.
 * Who sold it — `Sale.managerId`: earns the share of its payments and has it in their plan. May be nobody:
 * the client came by themselves (walked into a branch, or the autodrom's administrator passed the number on).
 * Who looks after it — the deal's responsible: gets the tasks and the «Доплатит до» reminder.
 */

/** Form value for "nobody sold it". */
export const NO_SELLER = "none";
export const NO_SELLER_LABEL = "Без менеджера — клиент пришёл сам";
/** Roles that sell and earn a share. The main administrator enters orders but is not a seller. */
export const SELLER_ROLES = ["SALES", "BRANCH_MANAGER"] as const;
/** Who may register an order nobody sold: those who answer for a branch. */
export const mayRegisterWalkIn = (role: string): boolean => role === "ADMIN" || role === "BRANCH_MANAGER";

/**
 * Who sold, from the order form. A sales manager always sells as themselves; a branch manager picks
 * "me" or "nobody"; the administrator has to name the seller or say there was none.
 * Returns the seller's id, null for "nobody", or an error text.
 */
export function pickSeller(viewer: { id: string; role: string }, raw: string | null, sellers: string[]): { sellerId: string | null } | { error: string } {
  if (viewer.role === "SALES") return { sellerId: viewer.id };
  if (raw === NO_SELLER) return { sellerId: null };
  if (viewer.role === "BRANCH_MANAGER") return { sellerId: viewer.id };
  if (!raw) return { error: "Укажите, кто продал: менеджера или «Без менеджера»" };
  if (!sellers.includes(raw)) return { error: "Продавцом может быть менеджер по продажам или менеджер филиала" };
  return { sellerId: raw };
}

/**
 * Who looks after the deal of a new order: the seller; without one, the branch's keeper; without a keeper,
 * the branch's own manager (the person typing, if they are one); and at last whoever typed the order in —
 * that is how the shared branches (online, autodrom) work until a keeper is named.
 */
export function dealKeeper(o: { sellerId: string | null; keeperId: string | null; branchManagers: string[]; authorId: string }): string {
  if (o.sellerId) return o.sellerId;
  if (o.keeperId) return o.keeperId;
  if (o.branchManagers.includes(o.authorId)) return o.authorId;
  return o.branchManagers[0] ?? o.authorId;
}
