import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { requireSection } from "@/lib/lms/access";
import { minutesTaught, monthRange, pay } from "@/lib/lms/payroll";
import { fmtMoney } from "@/lib/lms/time";
import { Badge, LinkButton, PageHeader, Table, Td } from "../_ui/ui";

export default async function TeachersPage() {
  const viewer = await requireSection("teachers");
  const teachers = await prisma.teacher.findMany({ orderBy: [{ active: "desc" }, { name: "asc" }] });
  const month = monthRange();
  const minutes = await minutesTaught(month.from, month.to);
  const isAdmin = viewer.role === "ADMIN";

  return (
    <>
      <PageHeader
        title="Преподаватели"
        subtitle={`Часы и оплата — за ${month.label} (проведённые занятия)`}
        actions={isAdmin && <LinkButton href="/dashboard/teachers/new">Добавить преподавателя</LinkButton>}
      />
      <Table head={["Имя", "Телефон", "Ведёт", "Ставка/час", "Часов в месяце", ...(isAdmin ? ["К оплате"] : [])]} empty="Преподавателей пока нет">
        {teachers.map((t) => {
          const m = minutes.get(t.id) ?? 0;
          return (
            <tr key={t.id} className={`hover:bg-gray-50 ${t.active ? "" : "opacity-50"}`}>
              <Td>
                <Link href={`/dashboard/teachers/${t.id}`} className="font-medium hover:underline">
                  {t.name}
                </Link>
                {!t.active && <span className="ml-2"><Badge>не работает</Badge></span>}
              </Td>
              <Td className="text-gray-600">{t.phone ?? "—"}</Td>
              <Td>
                <div className="flex gap-1">
                  {t.canTheory && <Badge tone="blue">теория</Badge>}
                  {t.canDriving && <Badge tone="green">вождение</Badge>}
                </div>
              </Td>
              <Td>{fmtMoney(t.hourlyRate)}</Td>
              <Td>{(m / 60).toLocaleString("ru-RU", { maximumFractionDigits: 1 })}</Td>
              {isAdmin && <Td className="font-medium">{fmtMoney(pay(m, t.hourlyRate))}</Td>}
            </tr>
          );
        })}
      </Table>
    </>
  );
}
