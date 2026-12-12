import { Inter } from "next/font/google";
import { redirect } from "next/navigation";
import { signOut } from "@/auth";
import { canSee, getViewer, ROLE_LABEL, type Section } from "@/lib/lms/access";
import { prisma } from "@/lib/prisma";
import { Main } from "./_ui/main";
import { Nav, type NavItem } from "./_ui/nav";
import { ThemeToggle } from "./_ui/theme";
import { Toaster } from "./_ui/toast";

const inter = Inter({ subsets: ["latin", "cyrillic"], display: "swap" });

export const metadata = { title: "Панель", robots: { index: false, follow: false } };

const NAV: { key: Section; href: string; label: string }[] = [
  { key: "dashboard", href: "/dashboard", label: "Дашборд" },
  { key: "leads", href: "/dashboard/leads", label: "Лиды" },
  { key: "sales", href: "/dashboard/sales", label: "Продажи" },
  { key: "trials", href: "/dashboard/trials", label: "Пробные" },
  { key: "schedule", href: "/dashboard/schedule", label: "Расписание" },
  { key: "groups", href: "/dashboard/groups", label: "Группы" },
  { key: "students", href: "/dashboard/students", label: "Студенты" },
  { key: "teachers", href: "/dashboard/teachers", label: "Преподаватели" },
  { key: "branches", href: "/dashboard/branches", label: "Филиалы" },
  { key: "tasks", href: "/dashboard/tasks", label: "Задачи" },
  { key: "staff", href: "/dashboard/staff", label: "Сотрудники" },
];

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const viewer = await getViewer();
  if (!viewer) redirect("/login");

  const branch = viewer.branchId ? await prisma.branch.findUnique({ where: { id: viewer.branchId }, select: { name: true } }) : null;
  const items: NavItem[] = NAV.filter((n) => canSee(viewer, n.key));

  return (
    <div data-app className={`${inter.className} flex min-h-screen bg-gray-50 text-gray-900`}>
      <aside className="sticky top-0 hidden h-screen w-60 shrink-0 flex-col border-r border-gray-200 bg-white px-3 py-5 md:flex">
        <p className="px-3 text-lg font-bold tracking-tight">Jol Bastau</p>
        <p className="mb-6 px-3 text-xs text-gray-500">Автошкола · LMS</p>
        <Nav items={items} />
        <div className="mt-auto border-t border-gray-100 px-3 pt-4">
          <p className="truncate text-sm font-medium">{viewer.name}</p>
          <p className="text-xs text-gray-500">{ROLE_LABEL[viewer.role]}</p>
          {branch && <p className="text-xs text-gray-500">{branch.name}</p>}
          <form
            action={async () => {
              "use server";
              await signOut({ redirectTo: "/login" });
            }}
          >
            <button type="submit" className="mt-3 text-xs text-gray-500 hover:text-gray-900">
              Выйти
            </button>
          </form>
          <ThemeToggle />
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Compact top nav for narrow screens */}
        <div className="border-b border-gray-200 bg-white px-4 py-3 md:hidden">
          <div className="mb-2 flex items-center justify-between"><p className="font-bold">Jol Bastau</p><ThemeToggle compact /></div>
          <div className="-mx-1 overflow-x-auto">
            <Nav items={items} horizontal />
          </div>
        </div>
        <Main>{children}</Main>
      </div>
      <Toaster />
    </div>
  );
}
