import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { branchFilter, requireSection } from "@/lib/lms/access";
import { fmtDate, fmtTime, WEEKDAY_SHORT } from "@/lib/lms/time";
import { Badge, LinkButton, PageHeader, Table, Td } from "../_ui/ui";

export default async function GroupsPage() {
  const viewer = await requireSection("groups");
  const now = new Date();
  const groups = await prisma.group.findMany({
    where: branchFilter(viewer),
    include: {
      branch: true,
      teacher: true,
      room: true,
      _count: { select: { memberships: { where: { leftAt: null } } } },
      lessons: { select: { startsAt: true, endsAt: true, status: true }, orderBy: { startsAt: "asc" } },
    },
    orderBy: { firstLessonAt: "desc" },
  });

  return (
    <>
      <PageHeader title="Группы" subtitle="Теоретические группы и их расписание" actions={<LinkButton href="/dashboard/groups/new">Создать группу</LinkButton>} />
      <Table head={["Группа", "Филиал", "Преподаватель", "Расписание", "Студенты", "Прогресс", "Период"]} empty="Групп пока нет">
        {groups.map((g) => {
          const held = g.lessons.filter((l) => l.status === "SCHEDULED" && l.endsAt <= now).length;
          const total = g.lessons.filter((l) => l.status === "SCHEDULED").length;
          const last = g.lessons.at(-1);
          const finished = last ? last.endsAt <= now : false;
          return (
            <tr key={g.id} className="hover:bg-gray-50">
              <Td>
                <Link href={`/dashboard/groups/${g.id}`} className="font-medium hover:underline">{g.name}</Link>
                {finished && <span className="ml-2"><Badge>завершена</Badge></span>}
              </Td>
              <Td className="text-gray-600">{g.branch.name} · {g.room.name}</Td>
              <Td className="text-gray-600">{g.teacher.name}</Td>
              <Td className="whitespace-nowrap text-gray-600">
                {g.weekdays.map((d) => WEEKDAY_SHORT[d - 1]).join(", ")} · {fmtTime(g.firstLessonAt)} · {g.durationMin} мин
              </Td>
              <Td>{g._count.memberships}/{g.room.capacity}</Td>
              <Td>
                <div className="flex items-center gap-2">
                  <div className="h-1.5 w-20 overflow-hidden rounded-full bg-gray-100">
                    <div className="h-full bg-gray-900" style={{ width: `${total ? (held / total) * 100 : 0}%` }} />
                  </div>
                  <span className="text-xs text-gray-500">{held}/{total}</span>
                </div>
              </Td>
              <Td className="whitespace-nowrap text-gray-500">
                {fmtDate(g.firstLessonAt)}{last && ` — ${fmtDate(last.startsAt)}`}
              </Td>
            </tr>
          );
        })}
      </Table>
    </>
  );
}
