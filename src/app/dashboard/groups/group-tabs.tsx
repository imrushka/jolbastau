import Link from "next/link";

/** «Группы» and «Набор»: the groups that exist, and the people from whom the next ones gather. */
export function GroupTabs({ tab, waiting }: { tab: "groups" | "pool"; waiting?: number }) {
  const cls = (on: boolean) => `rounded-lg px-4 py-1.5 text-sm font-medium ${on ? "bg-white shadow-sm" : "text-gray-600 hover:text-gray-900"}`;
  return (
    <div className="mb-6 inline-flex flex-wrap rounded-xl bg-gray-100 p-1">
      <Link href="/dashboard/groups" className={cls(tab === "groups")}>Группы</Link>
      <Link href="/dashboard/groups/pool" className={cls(tab === "pool")}>Набор{waiting ? <span className="ml-1.5 rounded-full bg-violet-100 px-1.5 text-xs font-semibold text-violet-800">{waiting}</span> : null}</Link>
    </div>
  );
}
