import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { requireSection } from "@/lib/lms/access";
import { getBalances } from "@/lib/lms/queries";
import { fmtDate, hoursNumber } from "@/lib/lms/time";
import { Badge, inputCls, LinkButton, PageHeader, Table, Td } from "../_ui/ui";

const FILTERS = { all: "Все", inGroup: "В группе", noGroup: "Без группы", idle: "Занятия закончились", leads: "Без покупок" } as const;
type Filter = keyof typeof FILTERS;

export default async function StudentsPage({ searchParams }: PageProps<"/dashboard/students">) {
  await requireSection("students");
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q.trim() : "";
  const filter: Filter = typeof sp.f === "string" && sp.f in FILTERS ? (sp.f as Filter) : "all";

  const students = await prisma.student.findMany({
    where: q ? { OR: [{ name: { contains: q, mode: "insensitive" } }, { phone: { contains: q } }, { iin: { contains: q } }] } : {},
    include: {
      memberships: { where: { leftAt: null }, include: { group: { include: { branch: true } } } },
      _count: { select: { sales: true } },
    },
    orderBy: { createdAt: "desc" },
    take: 500,
  });
  const balances = await getBalances(students.map((s) => s.id));

  const rows = students
    .map((s) => {
      const b = balances.get(s.id)!;
      const group = s.memberships[0]?.group ?? null;
      const idle = s._count.sales > 0 && b.theory.remaining <= 0 && b.driving.remaining <= 0;
      return { s, b, group, idle, lead: s._count.sales === 0 };
    })
    .filter((r) =>
      filter === "inGroup" ? r.group : filter === "noGroup" ? !r.group : filter === "idle" ? r.idle : filter === "leads" ? r.lead : true,
    );

  return (
    <>
      <PageHeader
        title="Студенты"
        subtitle="Студенты принадлежат компании и могут заниматься в группах любого филиала"
        actions={<LinkButton href="/dashboard/students/new">Добавить студента</LinkButton>}
      />

      <form className="mb-4 flex flex-wrap items-center gap-2">
        <input name="q" defaultValue={q} placeholder="Поиск: имя, телефон, ИИН" className={`${inputCls} max-w-xs`} />
        {filter !== "all" && <input type="hidden" name="f" value={filter} />}
        <button className="rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm hover:bg-gray-50">Найти</button>
        <div className="ml-auto flex flex-wrap gap-1">
          {(Object.keys(FILTERS) as Filter[]).map((f) => (
            <Link
              key={f}
              href={{ query: { ...(q ? { q } : {}), ...(f !== "all" ? { f } : {}) } }}
              className={`rounded-full px-3 py-1 text-xs font-medium ${f === filter ? "bg-gray-900 text-white" : "bg-white text-gray-600 ring-1 ring-gray-200 hover:bg-gray-50"}`}
            >
              {FILTERS[f]}
            </Link>
          ))}
        </div>
      </form>

      <Table head={["Студент", "Телефон", "Группа", "Теория, ч (ост.)", "Вождение, ч (ост.)", "Статус", "Добавлен"]} empty="Студентов не найдено">
        {rows.map(({ s, b, group, idle, lead }) => (
          <tr key={s.id} className="hover:bg-gray-50">
            <Td>
              <Link href={`/dashboard/students/${s.id}`} className="font-medium hover:underline">{s.name}</Link>
            </Td>
            <Td className="text-gray-600">{s.phone ?? "—"}</Td>
            <Td className="text-gray-600">
              {group ? (
                <Link href={`/dashboard/groups/${group.id}`} className="hover:underline">{group.name} <span className="text-gray-400">· {group.branch.name}</span></Link>
              ) : "—"}
            </Td>
            <Td>{hoursNumber(b.theory.remaining)}</Td>
            <Td>{hoursNumber(b.driving.remaining)}</Td>
            <Td>
              {lead ? <Badge tone="violet">без покупок</Badge> : idle ? <Badge>закончил</Badge> : group ? <Badge tone="green">учится</Badge> : <Badge tone="amber">ждёт группу</Badge>}
            </Td>
            <Td className="text-gray-500">{fmtDate(s.createdAt)}</Td>
          </tr>
        ))}
      </Table>
    </>
  );
}
