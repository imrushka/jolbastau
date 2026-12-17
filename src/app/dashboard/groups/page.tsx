import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { branchFilter, requireSection } from "@/lib/lms/access";
import { courseHours, teacherWarning } from "@/lib/lms/schedule";
import { fmtDate, fmtHours, fmtTime, hoursNumber, WEEKDAY_SHORT } from "@/lib/lms/time";
import { LANG_LABEL } from "@/lib/lms/group-match";
import { Badge, LinkButton, PageHeader, Table, Td } from "../_ui/ui";
import { GroupTabs } from "./group-tabs";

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
      lessons: { select: { startsAt: true, endsAt: true, status: true, cardSubmittedAt: true }, orderBy: { startsAt: "asc" } },
    },
    orderBy: { firstLessonAt: "desc" },
  });

  const waiting = await prisma.groupWish.count({ where: { closedAt: null, ...branchFilter(viewer), lead: { stage: { kind: { not: "LOST" } } } } });

  return (
    <>
      <PageHeader title="Группы" subtitle="Теоретические группы и их расписание" actions={<LinkButton href="/dashboard/groups/new">Создать группу</LinkButton>} />
      <GroupTabs tab="groups" waiting={waiting} />
      <Table head={["Группа", "Филиал", "Преподаватель", "Расписание", "Студенты", "Проведено", "Период"]} empty="Групп пока нет">
        {groups.map((g) => {
          const h = courseHours(g.totalMinutes, g.lessons);
          const count = g.lessons.filter((l) => l.status === "SCHEDULED").length;
          const last = g.lessons.at(-1);
          const finished = last ? last.endsAt <= now : false;
          const warn = teacherWarning({ teacherId: g.teacherId, firstLessonAt: g.firstLessonAt, lastLessonAt: last?.endsAt }, now);
          const over = g._count.memberships > g.room.capacity;
          return (
            <tr key={g.id} className="hover:bg-gray-50">
              <Td>
                <Link href={`/dashboard/groups/${g.id}`} className="font-medium hover:underline">{g.name}</Link>
                {finished && <span className="ml-2"><Badge>завершена</Badge></span>}
                {over && <span className="ml-2"><Badge tone="red">переполнена</Badge></span>}
              </Td>
              <Td className="text-gray-600">{g.branch.name} · {g.room.name}</Td>
              <Td className="text-gray-600">
                {g.teacher?.name ?? <span className={warn?.level === "danger" ? "font-medium text-red-600" : warn ? "font-medium text-amber-700" : "text-gray-400"}>не назначен</span>}
                {warn && <p className="text-xs text-amber-700">{warn.text}</p>}
              </Td>
              <Td className="whitespace-nowrap text-gray-600">
                {g.weekdays.map((d) => WEEKDAY_SHORT[d - 1]).join(", ")} · с {fmtTime(g.firstLessonAt)} · занятий: {count}
                <p className={`text-xs ${g.language ? "text-gray-500" : "text-amber-700"}`}>{g.language ? LANG_LABEL[g.language] : "язык не указан"}</p>
                {h.unplaced > 0 && <p className="text-xs text-amber-700">не расставлено {fmtHours(h.unplaced)}</p>}
              </Td>
              <Td className={over ? "font-semibold text-red-600" : ""}>{g._count.memberships}/{g.room.capacity}</Td>
              <Td>
                <div className="flex items-center gap-2">
                  <div className="h-1.5 w-20 overflow-hidden rounded-full bg-gray-100">
                    <div className="h-full bg-gray-900" style={{ width: `${h.total ? (h.conducted / h.total) * 100 : 0}%` }} />
                  </div>
                  <span className="text-xs text-gray-500">{hoursNumber(h.conducted)} из {fmtHours(h.total)}</span>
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
