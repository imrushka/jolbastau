import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { branchFilter, requireSection } from "@/lib/lms/access";
import { monthRange } from "@/lib/lms/payroll";
import { CERT_LABEL, certState, contentsText, ORDER_STATUS_LABEL, orderState } from "@/lib/lms/pricing";
import { fmtDate, fmtDateTime, fmtMoney } from "@/lib/lms/time";
import { Badge, LinkButton, PageHeader, Stat, Table, Td } from "../_ui/ui";
import { Trials } from "./trials";

const TABS = [["sales", "Продажи"], ["debts", "Предоплаты и долги"], ["certs", "Сертификаты"], ["trials", "Пробные занятия"]] as const;
const STATUS_TONE = { CANCELLED: "gray", UNPAID: "red", PREPAID: "amber", PAID: "green" } as const;
const DAY = 86_400_000;

export default async function SalesPage({ searchParams }: PageProps<"/dashboard/sales">) {
  const viewer = await requireSection("sales");
  const sp = await searchParams;
  const tab = TABS.find(([k]) => k === sp.tab)?.[0] ?? "sales";
  const scope = branchFilter(viewer);
  const month = monthRange();

  const tabs = (
    <div className="mb-6 inline-flex flex-wrap rounded-xl bg-gray-100 p-1">
      {TABS.map(([key, label]) => (
        <Link
          key={key}
          href={key === "sales" ? "/dashboard/sales" : `/dashboard/sales?tab=${key}`}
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
  const header = (
    <PageHeader title="Продажи" subtitle={viewer.role === "SALES" ? "Ваши продажи" : undefined} actions={<LinkButton href="/dashboard/sales/new">Новая продажа</LinkButton>} />
  );
  const include = {
    student: { include: { memberships: { where: { leftAt: null }, include: { group: { select: { name: true, firstLessonAt: true } } } } } },
    manager: { select: { name: true } }, branch: true, payments: true,
  } as const;
  const now = new Date();

  if (tab === "debts") {
    const rows = (await prisma.sale.findMany({ where: { ...salesScope, cancelledAt: null }, include, orderBy: { createdAt: "asc" } }))
      .map((s) => ({ s, st: orderState(s), group: s.student.memberships[0]?.group ?? null }))
      .filter((r) => r.st.due > 0)
      .sort((a, b) => (a.group?.firstLessonAt.getTime() ?? Infinity) - (b.group?.firstLessonAt.getTime() ?? Infinity));
    return (
      <>
        {header}{tabs}
        <div className="mb-6 grid gap-4 sm:grid-cols-3">
          <Stat label="Заказов с долгом" value={rows.length} />
          <Stat label="Клиенты должны" value={fmtMoney(rows.reduce((n, r) => n + r.st.due, 0))} />
          <Stat label="Внесено предоплатами" value={fmtMoney(rows.reduce((n, r) => n + r.st.paid, 0))} />
        </div>
        <Table head={["Студент", "Состав", "Сумма", "Внесено", "Должен", "Группа", "Оформлен"]} empty="Долгов нет: все заказы оплачены полностью">
          {rows.map(({ s, st, group }) => {
            const days = group ? Math.ceil((group.firstLessonAt.getTime() - now.getTime()) / DAY) : null;
            return (
              <tr key={s.id} className="hover:bg-gray-50">
                <Td><Link href={`/dashboard/sales/${s.id}`} className="font-medium hover:underline">{s.student.name}</Link><div className="text-xs text-gray-500">{s.student.phone}</div></Td>
                <Td className="text-gray-600">{s.packageName ?? contentsText(s)}</Td>
                <Td>{fmtMoney(s.amount)}</Td>
                <Td>{fmtMoney(st.paid)}</Td>
                <Td className="font-semibold text-red-700">{fmtMoney(st.due)}</Td>
                <Td>
                  {group ? (
                    <span className="flex flex-wrap items-center gap-1.5">
                      {group.name}
                      <Badge tone={days! <= 0 ? "red" : days! <= 3 ? "amber" : "gray"}>{days! <= 0 ? "занятия уже идут" : `начало через ${days} дн.`}</Badge>
                    </span>
                  ) : s.theoryFormat === "OFFLINE" ? <span className="text-gray-400">не в группе</span> : "—"}
                </Td>
                <Td className="whitespace-nowrap text-gray-500">{fmtDate(s.createdAt)} · {Math.floor((now.getTime() - s.createdAt.getTime()) / DAY)} дн.</Td>
              </tr>
            );
          })}
        </Table>
      </>
    );
  }

  if (tab === "certs") {
    const ORDER = { TO_LAUNCH: 0, READY: 1, IN_PROGRESS: 2, WAIT_PAYMENT: 3, RECEIVED: 4, NONE: 5 } as const;
    const rows = (await prisma.sale.findMany({ where: { ...salesScope, cancelledAt: null, theoryFormat: { not: "NONE" } }, include, orderBy: { createdAt: "desc" }, take: 1000 }))
      .map((s) => ({ s, group: s.student.memberships[0]?.group ?? null, cert: certState(s, orderState(s).status, s.branch?.certDays ?? 75, now) }))
      .sort((a, b) => ORDER[a.cert.status] - ORDER[b.cert.status] || (a.cert.readyAt?.getTime() ?? 0) - (b.cert.readyAt?.getTime() ?? 0));
    const count = (k: string) => rows.filter((r) => r.cert.status === k).length;
    return (
      <>
        {header}{tabs}
        <div className="mb-6 grid gap-4 sm:grid-cols-4">
          <Stat label="Нужно запустить" value={count("TO_LAUNCH")} />
          <Stat label="Пора скачать" value={count("READY")} />
          <Stat label="Готовятся" value={count("IN_PROGRESS")} />
          <Stat label="Ждут полной оплаты" value={count("WAIT_PAYMENT")} />
        </div>
        <Table head={["Студент", "Теория", "Сертификат", "Срок", "Группа", "Филиал"]} empty="Заказов с теорией пока нет">
          {rows.map(({ s, group, cert }) => {
            const late = cert.status === "TO_LAUNCH" && s.theoryFormat === "OFFLINE" && group && group.firstLessonAt <= now;
            return (
              <tr key={s.id} className="hover:bg-gray-50">
                <Td><Link href={`/dashboard/sales/${s.id}`} className="font-medium hover:underline">{s.student.name}</Link><div className="text-xs text-gray-500">{s.student.phone}</div></Td>
                <Td>{s.theoryFormat === "ONLINE" ? "онлайн" : "очно"}</Td>
                <Td>
                  <Badge tone={cert.status === "RECEIVED" ? "green" : cert.status === "TO_LAUNCH" || cert.status === "READY" ? "red" : cert.status === "IN_PROGRESS" ? "blue" : "gray"}>{CERT_LABEL[cert.status]}</Badge>
                  {late && <span className="ml-1.5 text-xs font-medium text-red-700">группа уже началась</span>}
                </Td>
                <Td className="whitespace-nowrap text-gray-600">
                  {cert.status === "IN_PROGRESS" && `${fmtDate(cert.readyAt!)} · через ${cert.daysLeft} дн.`}
                  {cert.status === "READY" && `готов с ${fmtDate(cert.readyAt!)}`}
                  {cert.status === "RECEIVED" && `получен ${fmtDate(s.certReceivedAt!)}`}
                  {cert.status === "TO_LAUNCH" && s.theoryFormat === "OFFLINE" && group && `до ${fmtDate(group.firstLessonAt)}`}
                </Td>
                <Td className="text-gray-600">{group?.name ?? (s.theoryFormat === "OFFLINE" ? "не в группе" : "—")}</Td>
                <Td className="text-gray-600">{s.branch?.name ?? "—"}</Td>
              </tr>
            );
          })}
        </Table>
      </>
    );
  }

  const payScope = { cancelledAt: null, createdAt: { gte: month.from, lt: month.to }, sale: salesScope };
  const [sales, received, refunded, monthCount, classRefunds] = await Promise.all([
    prisma.sale.findMany({ where: salesScope, include, orderBy: { createdAt: "desc" }, take: 200 }),
    prisma.payment.aggregate({ where: { ...payScope, amount: { gt: 0 } }, _sum: { amount: true } }),
    prisma.payment.aggregate({ where: { ...payScope, amount: { lt: 0 } }, _sum: { amount: true } }),
    prisma.sale.count({ where: { ...salesScope, cancelledAt: null, createdAt: { gte: month.from, lt: month.to } } }),
    prisma.refund.aggregate({ where: { createdAt: { gte: month.from, lt: month.to } }, _sum: { amount: true } }),
  ]);

  return (
    <>
      {header}{tabs}
      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <Stat label={`Получено денег за ${month.label}`} value={fmtMoney(received._sum.amount ?? 0)} hint="все оплаты и предоплаты по дате поступления" />
        <Stat label="Заказов в месяце" value={monthCount} />
        {viewer.role === "ADMIN" && <Stat label="Возвраты в месяце" value={fmtMoney(-(refunded._sum.amount ?? 0) + (classRefunds._sum.amount ?? 0))} />}
      </div>
      <Table head={["Дата", "Студент", "Состав", "Сумма", "Оплата", "Менеджер", "Филиал"]} empty="Продаж пока нет">
        {sales.map((s) => {
          const st = orderState(s);
          return (
            <tr key={s.id} className={`hover:bg-gray-50 ${st.status === "CANCELLED" ? "text-gray-400" : ""}`}>
              <Td className="whitespace-nowrap text-gray-500">{fmtDateTime(s.createdAt)}</Td>
              <Td><Link href={`/dashboard/sales/${s.id}`} className="font-medium hover:underline">{s.student.name}</Link></Td>
              <Td>
                {s.packageName && <div className="font-medium">{s.packageName}</div>}
                <div className="text-xs text-gray-500">{contentsText(s)}</div>
              </Td>
              <Td className="font-medium">{fmtMoney(s.amount)}{s.discountPct > 0 && <div className="text-xs font-normal text-gray-500">скидка {s.discountPct}%</div>}</Td>
              <Td>
                <Badge tone={STATUS_TONE[st.status]}>{ORDER_STATUS_LABEL[st.status]}</Badge>
                {st.status === "PREPAID" && <div className="mt-0.5 text-xs text-gray-500">внесено {fmtMoney(st.paid)}</div>}
              </Td>
              <Td className="text-gray-600">{s.manager?.name ?? "—"}</Td>
              <Td className="text-gray-600">{s.branch?.name ?? "—"}</Td>
            </tr>
          );
        })}
      </Table>
    </>
  );
}
