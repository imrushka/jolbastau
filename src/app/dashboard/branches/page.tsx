import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { branchFilter, requireSection } from "@/lib/lms/access";
import { WEEKDAY_SHORT } from "@/lib/lms/time";
import { LinkButton, PageHeader, Table, Td } from "../_ui/ui";

export default async function BranchesPage() {
  const viewer = await requireSection("branches");
  const scope = branchFilter(viewer);
  const branches = await prisma.branch.findMany({
    where: scope.branchId ? { id: scope.branchId } : {},
    include: { rooms: true, _count: { select: { groups: true } } },
    orderBy: { name: "asc" },
  });

  return (
    <>
      <PageHeader
        title="Филиалы"
        subtitle="Адреса, часы работы, аудитории и прайс"
        actions={viewer.role === "ADMIN" && <LinkButton href="/dashboard/branches/new">Добавить филиал</LinkButton>}
      />
      <Table head={["Филиал", "Адрес", "Часы работы", "Аудитории", "Групп"]} empty="Филиалов пока нет">
        {branches.map((b) => (
          <tr key={b.id} className="hover:bg-gray-50">
            <Td>
              <Link href={`/dashboard/branches/${b.id}`} className="font-medium text-gray-900 hover:underline">
                {b.name}
              </Link>
              {b.online && <span className="ml-2 rounded-full bg-sky-50 px-2 py-0.5 text-xs font-medium text-sky-700">онлайн</span>}
              {b.autodrom && <span className="ml-2 rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-800">только вождение</span>}
            </Td>
            <Td className="text-gray-600">{b.address}</Td>
            <Td className="text-gray-600">
              {b.workDays.map((d) => WEEKDAY_SHORT[d - 1]).join(", ")} · {b.opensAt}–{b.closesAt}
            </Td>
            <Td className="text-gray-600">
              {b.rooms.length ? b.rooms.map((r) => `${r.name} (${r.capacity})`).join(", ") : "—"}
            </Td>
            <Td>{b._count.groups}</Td>
          </tr>
        ))}
      </Table>
    </>
  );
}
