import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { requireSection } from "@/lib/lms/access";
import { hours, monthRange, workload } from "@/lib/lms/payroll";
import { fmtMoney } from "@/lib/lms/time";
import { Badge, LinkButton, PageHeader, Table, Td } from "../_ui/ui";

export default async function TeachersPage({ searchParams }: PageProps<"/dashboard/teachers">) {
  const viewer = await requireSection("teachers");
  const sp = await searchParams;
  const month = monthRange(typeof sp.month === "string" ? sp.month : undefined);
  const [teachers, pending] = await Promise.all([
    prisma.teacher.findMany({ orderBy: [{ active: "desc" }, { name: "asc" }], include: { _count: { select: { availability: true } } } }),
    prisma.lesson.groupBy({
      by: ["teacherId"],
      where: { status: "SCHEDULED", cardSubmittedAt: null, endsAt: { lte: new Date() }, teacherId: { not: null }, type: { not: "TRIAL" } },
      _count: true,
    }),
  ]);
  const work = await workload(month.from, month.to);
  const pendingBy = new Map(pending.map((p) => [p.teacherId, p._count]));
  const isAdmin = viewer.role === "ADMIN";
  const total = [...work.values()].reduce((a, w) => a + w.pay, 0);

  return (
    <>
      <PageHeader
        title="Преподаватели"
        subtitle={
          <span className="flex items-center gap-2">
            <Link href={`?month=${month.prev}`} className="rounded border border-gray-300 px-2 hover:bg-gray-50">‹</Link>
            <span className="capitalize">{month.label}</span>
            <Link href={`?month=${month.next}`} className="rounded border border-gray-300 px-2 hover:bg-gray-50">›</Link>
            <span>· проведённые занятия (с карточкой посещаемости){isAdmin && ` · фонд: ${fmtMoney(total)}`}</span>
          </span>
        }
        actions={isAdmin && <LinkButton href="/dashboard/teachers/new">Добавить преподавателя</LinkButton>}
      />
      <Table head={["Имя", "Ведёт", "График", "Ставка/час", "Проведено", "Часов", ...(isAdmin ? ["К оплате"] : []), "Без карточки"]} empty="Преподавателей пока нет">
        {teachers.map((t) => {
          const w = work.get(t.id);
          const p = pendingBy.get(t.id) ?? 0;
          return (
            <tr key={t.id} className={`hover:bg-gray-50 ${t.active ? "" : "opacity-50"}`}>
              <Td>
                <Link href={`/dashboard/teachers/${t.id}?month=${month.key}`} className="font-medium hover:underline">{t.name}</Link>
                {!t.active && <span className="ml-2"><Badge>не работает</Badge></span>}
                {t.phone && <p className="text-xs text-gray-400">{t.phone}</p>}
              </Td>
              <Td>
                <div className="flex gap-1">
                  {t.canTheory && <Badge tone="blue">теория</Badge>}
                  {t.canDriving && <Badge tone="green">вождение</Badge>}
                </div>
              </Td>
              <Td>{t._count.availability ? <Badge tone="violet">{t._count.availability} окон</Badge> : <span className="text-xs text-gray-400">не задан</span>}</Td>
              <Td>{fmtMoney(t.hourlyRate)}</Td>
              <Td>{w?.lessons ?? 0}</Td>
              <Td>{hours(w?.minutes ?? 0)}</Td>
              {isAdmin && <Td className="font-medium">{fmtMoney(w?.pay ?? 0)}</Td>}
              <Td>{p ? <Badge tone="amber">{p}</Badge> : <span className="text-gray-300">—</span>}</Td>
            </tr>
          );
        })}
      </Table>
    </>
  );
}
