import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { branchFilter, requireSection } from "@/lib/lms/access";
import { monthRange } from "@/lib/lms/payroll";
import { fmtDateTime, fmtMoney } from "@/lib/lms/time";
import { Badge, LinkButton, PageHeader, Stat, Table, Td } from "../_ui/ui";
import { Trials } from "./trials";

export default async function SalesPage({ searchParams }: PageProps<"/dashboard/sales">) {
  const viewer = await requireSection("sales");
  const sp = await searchParams;
  const tab = sp.tab === "trials" ? "trials" : "sales";
  const scope = branchFilter(viewer);
  const month = monthRange();

  const tabs = (
    <div className="mb-6 inline-flex rounded-xl bg-gray-100 p-1">
      {[
        ["sales", "Продажи"],
        ["trials", "Пробные занятия"],
      ].map(([key, label]) => (
        <Link
          key={key}
          href={key === "sales" ? "/dashboard/sales" : "/dashboard/sales?tab=trials"}
          className={`rounded-lg px-4 py-1.5 text-sm font-medium ${tab === key ? "bg-white shadow-sm" : "text-gray-600 hover:text-gray-900"}`}
        >
          {label}
        </Link>
      ))}
    </div>
  );

  if (tab === "trials") {
    const one = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : "");
    return <Trials viewer={viewer} tabs={tabs} branchParam={one("branch")} dateParam={one("date")} slotParam={one("slot")} studentParam={one("student")} />;
  }

  const salesScope = viewer.role === "SALES" ? { managerId: viewer.id } : scope;
  const [sales, monthAgg, refundAgg] = await Promise.all([
    prisma.sale.findMany({
      where: salesScope,
      include: { student: true, manager: { select: { name: true } }, branch: true },
      orderBy: { createdAt: "desc" },
      take: 200,
    }),
    prisma.sale.aggregate({ where: { ...salesScope, createdAt: { gte: month.from, lt: month.to } }, _sum: { amount: true }, _count: true }),
    prisma.refund.aggregate({ where: { createdAt: { gte: month.from, lt: month.to } }, _sum: { amount: true } }),
  ]);

  return (
    <>
      <PageHeader
        title="Продажи"
        subtitle={viewer.role === "SALES" ? "Ваши продажи" : undefined}
        actions={<LinkButton href="/dashboard/sales/new">Новая продажа</LinkButton>}
      />
      {tabs}
      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <Stat label={`Выручка за ${month.label}`} value={fmtMoney(monthAgg._sum.amount ?? 0)} />
        <Stat label="Продаж в месяце" value={monthAgg._count} />
        {viewer.role === "ADMIN" && <Stat label="Возвраты в месяце" value={fmtMoney(refundAgg._sum.amount ?? 0)} />}
      </div>
      <Table head={["Дата", "Студент", "Состав", "Сумма", "Менеджер", "Филиал"]} empty="Продаж пока нет">
        {sales.map((s) => (
          <tr key={s.id} className="hover:bg-gray-50">
            <Td className="whitespace-nowrap text-gray-500">{fmtDateTime(s.createdAt)}</Td>
            <Td>
              <Link href={`/dashboard/students/${s.studentId}`} className="font-medium hover:underline">{s.student.name}</Link>
            </Td>
            <Td>
              <div className="flex flex-wrap gap-1">
                {s.theoryClasses > 0 && <Badge tone="blue">теория ×{s.theoryClasses}</Badge>}
                {s.drivingClasses > 0 && <Badge tone="green">вождение ×{s.drivingClasses}</Badge>}
                {s.spravka && <Badge>справка 073У</Badge>}
                {s.pddSubscription && <Badge tone="amber">ПДД</Badge>}
              </div>
            </Td>
            <Td className="font-medium">{fmtMoney(s.amount)}</Td>
            <Td className="text-gray-600">{s.manager?.name ?? "—"}</Td>
            <Td className="text-gray-600">{s.branch?.name ?? "—"}</Td>
          </tr>
        ))}
      </Table>
    </>
  );
}

