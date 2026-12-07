import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { branchFilter, requireSection } from "@/lib/lms/access";
import { monthRange } from "@/lib/lms/payroll";
import { addDays, fmtDateTime, fmtMoney, fmtRange, todayLocal } from "@/lib/lms/time";
import { createTrial, setLessonStatus } from "../_actions/lessons";
import { setAttendance } from "../_actions/lessons";
import { ActionForm, AutoSubmitSelect, SubmitButton } from "../_ui/form";
import { DateTimeFields, RoomField, SelectField, StudentPicker } from "../_ui/pickers";
import { ATTENDANCE_LABEL, Badge, Card, Field, inputCls, LinkButton, PageHeader, Stat, Table, Td } from "../_ui/ui";

export default async function SalesPage({ searchParams }: PageProps<"/dashboard/sales">) {
  const viewer = await requireSection("sales");
  const tab = (await searchParams).tab === "trials" ? "trials" : "sales";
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

  if (tab === "trials") return <Trials viewer={viewer} tabs={tabs} />;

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

async function Trials({ viewer, tabs }: { viewer: Awaited<ReturnType<typeof requireSection>>; tabs: React.ReactNode }) {
  const scope = branchFilter(viewer);
  const now = new Date();
  const since = new Date(now.getTime() - 30 * 24 * 3600_000);
  const [trials, students, teachers, branches, rooms] = await Promise.all([
    prisma.lesson.findMany({
      where: { type: "TRIAL", ...scope, startsAt: { gte: since } },
      include: { teacher: true, branch: true, room: true, attendances: { include: { student: { include: { _count: { select: { sales: true } } } } } } },
      orderBy: { startsAt: "desc" },
    }),
    prisma.student.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
    prisma.teacher.findMany({ where: { active: true }, orderBy: { name: "asc" } }),
    prisma.branch.findMany({ where: scope.branchId ? { id: scope.branchId } : {}, orderBy: { name: "asc" } }),
    prisma.room.findMany({ where: scope, include: { branch: true }, orderBy: { name: "asc" } }),
  ]);
  const upcoming = trials.filter((t) => t.endsAt > now).reverse();
  const past = trials.filter((t) => t.endsAt <= now);
  const converted = past.filter((t) => (t.attendances[0]?.student._count.sales ?? 0) > 0).length;

  const row = (t: (typeof trials)[number]) => {
    const a = t.attendances[0];
    const bought = (a?.student._count.sales ?? 0) > 0;
    return (
      <tr key={t.id} className={`hover:bg-gray-50 ${t.status === "CANCELLED" ? "opacity-50" : ""}`}>
        <Td className="whitespace-nowrap">
          <Link href={`/dashboard/lessons/${t.id}`} className="hover:underline">{fmtRange(t.startsAt, t.endsAt)}</Link>
        </Td>
        <Td>
          {a ? <Link href={`/dashboard/students/${a.studentId}`} className="font-medium hover:underline">{a.student.name}</Link> : "—"}
          {a?.student.phone && <p className="whitespace-nowrap text-xs text-gray-400">{a.student.phone}</p>}
        </Td>
        <Td className="text-gray-600">{t.teacher.name}</Td>
        <Td className="text-gray-600">{t.branch.name}{t.room && ` · ${t.room.name}`}</Td>
        <Td>
          {a && t.status !== "CANCELLED" && (
            <ActionForm action={setAttendance} className="">
              <input type="hidden" name="id" value={a.id} />
              <AutoSubmitSelect name="status" defaultValue={a.status} className="rounded-md border border-gray-200 bg-white px-2 py-1 text-xs">
                {Object.entries(ATTENDANCE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </AutoSubmitSelect>
            </ActionForm>
          )}
          {t.status === "CANCELLED" && <Badge tone="red">отменено</Badge>}
        </Td>
        <Td>
          {bought ? (
            <Badge tone="green">купил</Badge>
          ) : a ? (
            <Link href={`/dashboard/sales/new?student=${a.studentId}`} className="text-xs font-medium text-gray-900 underline">Оформить продажу</Link>
          ) : null}
        </Td>
        <Td>
          <ActionForm action={setLessonStatus}>
            <input type="hidden" name="id" value={t.id} />
            <input type="hidden" name="status" value={t.status === "CANCELLED" ? "SCHEDULED" : "CANCELLED"} />
            <SubmitButton variant="secondary" size="sm">{t.status === "CANCELLED" ? "Вернуть" : "Отменить"}</SubmitButton>
          </ActionForm>
        </Td>
      </tr>
    );
  };

  const head = ["Время", "Студент", "Преподаватель", "Где", "Посещение", "Продажа", ""];

  return (
    <>
      <PageHeader title="Продажи" subtitle="Пробное занятие — 30 минут, один преподаватель и один студент" />
      {tabs}
      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <Stat label="Впереди" value={upcoming.length} />
        <Stat label="Проведено за 30 дней" value={past.filter((t) => t.status !== "CANCELLED").length} />
        <Stat label="Купили после пробного" value={converted} hint={past.length ? `${Math.round((converted / past.length) * 100)}% конверсия` : undefined} />
      </div>
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_400px]">
        <div className="flex flex-col gap-6">
          <div>
            <h2 className="mb-2 text-sm font-semibold text-gray-700">Запланированные</h2>
            <Table head={head} empty="Нет запланированных пробных">{upcoming.map(row)}</Table>
          </div>
          <div>
            <h2 className="mb-2 text-sm font-semibold text-gray-700">Прошедшие (30 дней)</h2>
            <Table head={head} empty="Пока нет">{past.map(row)}</Table>
          </div>
        </div>
        <Card title="Записать на пробное" className="h-fit">
          <ActionForm action={createTrial} resetOnSuccess>
            <StudentPicker students={students} />
            <SelectField label="Преподаватель" name="teacherId" options={teachers} />
            {viewer.role !== "BRANCH_MANAGER" && <SelectField label="Филиал" name="branchId" options={branches} />}
            <RoomField rooms={rooms} required={false} label="Аудитория / тренажёр" />
            <DateTimeFields date={addDays(todayLocal(), 1)} time="12:00" showDuration={false} />
            <Field label="Комментарий"><input name="notes" className={inputCls} /></Field>
            <div><SubmitButton>Записать на 30 минут</SubmitButton></div>
          </ActionForm>
        </Card>
      </div>
    </>
  );
}
