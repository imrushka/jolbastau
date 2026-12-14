"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Building2, CalendarClock, CalendarDays, GraduationCap, LayoutDashboard, MessagesSquare, ShoppingBag, SquareKanban, UserCog, Users, UsersRound, Wallet } from "lucide-react";

const ICONS = {
  dashboard: LayoutDashboard,
  leads: MessagesSquare,
  sales: ShoppingBag,
  trials: CalendarClock,
  schedule: CalendarDays,
  groups: UsersRound,
  students: Users,
  teachers: GraduationCap,
  branches: Building2,
  tasks: SquareKanban,
  pay: Wallet,
  staff: UserCog,
};

export type NavItem = { key: keyof typeof ICONS; href: string; label: string };

export function Nav({ items, horizontal = false }: { items: NavItem[]; horizontal?: boolean }) {
  const pathname = usePathname();
  return (
    <nav className={horizontal ? "flex gap-1 whitespace-nowrap" : "flex flex-col gap-0.5"}>
      {items.map((item) => {
        const Icon = ICONS[item.key];
        const active = item.href === "/dashboard" ? pathname === "/dashboard" : pathname.startsWith(item.href);
        return (
          <Link
            key={item.key}
            href={item.href}
            className={`flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
              active ? "bg-gray-900 text-white" : "text-gray-600 hover:bg-gray-100 hover:text-gray-900"
            }`}
          >
            <Icon size={18} strokeWidth={1.8} />
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}
