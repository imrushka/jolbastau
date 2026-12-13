"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useMeta } from "./client";

const TABS = [
  { href: "/dashboard/leads", label: "Воронка" },
  { href: "/dashboard/leads/chats", label: "Чаты" },
  { href: "/dashboard/leads/tasks", label: "Задачи" },
  { href: "/dashboard/leads/stats", label: "Статистика", admin: true },
  { href: "/dashboard/leads/settings", label: "Настройки", admin: true },
];

/** Top bar of the CRM section: title, view switcher, and whatever the page adds on the right. */
export function CrmBar({ children }: { children?: React.ReactNode }) {
  const pathname = usePathname();
  const meta = useMeta();
  return (
    <header className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 border-b border-gray-200 bg-white px-4 py-2.5 md:px-6">
      <h1 className="text-lg font-semibold tracking-tight">Лиды</h1>
      <nav className="inline-flex max-w-full overflow-x-auto rounded-lg bg-gray-100 p-0.5">
        {TABS.filter((t) => !t.admin || meta?.admin).map((t) => (
          <Link key={t.href} href={t.href} className={`shrink-0 rounded-md px-3 py-1 text-sm font-medium ${pathname === t.href ? "bg-white text-gray-900 shadow-sm" : "text-gray-600 hover:text-gray-900"}`}>
            {t.label}
          </Link>
        ))}
      </nav>
      {meta && !meta.connected && pathname !== "/dashboard/leads/settings" && (meta.admin ? (
        <Link href="/dashboard/leads/settings" className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-medium text-amber-800 hover:bg-amber-200">
          WhatsApp не подключён
        </Link>
      ) : (
        <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-medium text-amber-800">WhatsApp не подключён</span>
      ))}
      <div className="ml-auto flex flex-wrap items-center gap-2">{children}</div>
    </header>
  );
}
