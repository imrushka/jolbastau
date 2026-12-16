import Link from "next/link";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireSection, saleScope, sellBranchScope } from "@/lib/lms/access";
import { dayText, debtRank, dueState, groupRisk, URGENT_RANK } from "@/lib/lms/due";
import { monthRange } from "@/lib/lms/payroll";
import { CERT_LABEL, certState, contentsText, ORDER_STATUS_LABEL, orderState } from "@/lib/lms/pricing";
import { NO_SELLER } from "@/lib/lms/seller";
import { addDays, fmtDate, fmtDateTime, fmtMoney, parseLocal, todayLocal } from "@/lib/lms/time";
import { DateInput, Select } from "../_ui/controls";
import { fmtDay } from "../_ui/pay-bits";
import { Badge, LinkButton, PageHeader, Stat, Table, Td } from "../_ui/ui";

const TABS = [["sales", "Продажи"], ["debts", "Предоплаты и долги"], ["certs", "Сертификаты"]] as const;
const STATUS_TONE = { CANCELLED: "gray", UNPAID: "red", PREPAID: "amber", PAID: "green" } as const;
const DAY = 86_400_000;

const PERIODS = [["month", "Этот месяц"], ["prev", "Прошлый месяц"], ["week", "7 дней"], ["today", "Сегодня"], ["all", "Всё время"]] as const;
type PeriodKey = (typeof PERIODS)[number][0];
const isDay = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`));

/** The days the list and the totals cover: a ready-made period, or the user's own from–to (both days included). */
function resolvePeriod(sp: Record<string, string | string[] | undefined>, today: string): { key: PeriodKey | "custom"; fromDay: string; toDay: string; label: string } {
  let [fromDay, toDay] = [isDay(sp.from) ? sp.from : "", isDay(sp.to) ? sp.to : ""];
  if (fromDay || toDay) {
    if (fromDay && toDay && fromDay > toDay) [fromDay, toDay] = [toDay, fromDay];
    const label = fromDay && toDay ? (fromDay === toDay ? fmtDay(fromDay) : `${fmtDay(fromDay)} – ${fmtDay(toDay)}`) : fromDay ? `с ${fmtDay(fromDay)}` : `по ${fmtDay(toDay)}`;
    return { key: "custom", fromDay, toDay, label };
  }
  const key = PERIODS.find(([k]) => k === sp.period)?.[0] ?? "month";
  const firstOf = (day: string) => `${day.slice(0, 7)}-01`;
  if (key === "all") return { key, fromDay: "", toDay: "", label: "всё время" };
  if (key === "today") return { key, fromDay: today, toDay: today, label: "сегодня" };
  if (key === "week") return { key, fromDay: addDays(today, -6), toDay: today, label: "7 дней" };
  if (key === "prev") {
    const last = addDays(firstOf(today), -1);
    return { key, fromDay: firstOf(last), toDay: last, label: monthRange(last.slice(0, 7)).label.replace(/\s*г\.$/, "") };
  }
  return { key, fromDay: firstOf(today), toDay: addDays(firstOf(addDays(firstOf(today), 31)), -1), label: monthRange(today.slice(0, 7)).label.replace(/\s*г\.$/, "") };
}

export default async function SalesPage({ searchParams }: PageProps<"/dashboard/sales">) {
  const viewer = await requireSection("sales");
  const sp = await searchParams;
  // Trials used to be a tab here; they have their own section now.
  if (sp.tab === "trials") redirect(`/dashboard/trials${typeof sp.student === "string" ? `?student=${encodeURIComponent(sp.student)}` : ""}`);
  const tab = TABS.find(([k]) => k === sp.tab)?.[0] ?? "sales";
  const scope = saleScope(viewer);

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
    const today = todayLocal(now);
    const rows = (await prisma.sale.findMany({ where: { ...salesScope, cancelledAt: null }, include, orderBy: { createdAt: "asc" } }))
      .map((s) => {
        const st = orderState(s);
        const group = s.theoryFormat === "OFFLINE" ? s.student.memberships[0]?.group ?? null : null;
        const groupDay = group ? todayLocal(group.firstLessonAt) : null;
        const due = dueState({ due: st.due, dueDay: s.dueDay }, today);
        // What needs a person today: a group that runs or is about to start with the debt open, a promised day that has passed or is today.
        const risk = groupRisk(groupDay, today);
        const late = !!s.dueDay && !!groupDay && s.dueDay > groupDay;
        const rank = debtRank({ due: st.due, paid: st.paid, dueDay: s.dueDay, groupDay }, today);
        return { s, st, group, due, risk, late, rank };
      })
      .filter((r) => r.st.due > 0)
      .sort((a, b) => a.rank - b.rank || (a.s.dueDay ?? "9999").localeCompare(b.s.dueDay ?? "9999") || (a.group?.firstLessonAt.getTime() ?? Infinity) - (b.group?.firstLessonAt.getTime() ?? Infinity));
    const urgent = rows.filter((r) => r.rank <= URGENT_RANK);
    return (
      <>
        {header}{tabs}
        <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <Stat label="Заказов с долгом" value={rows.length} />
          <Stat label="Клиенты должны" value={fmtMoney(rows.reduce((n, r) => n + r.st.due, 0))} />
          <Stat label="Внесено предоплатами" value={fmtMoney(rows.reduce((n, r) => n + r.st.paid, 0))} />
          <Stat label="Требуют внимания" value={urgent.length} hint={urgent.length ? `на ${fmtMoney(urgent.reduce((n, r) => n + r.st.due, 0))}: день доплаты прошёл или сегодня, либо группа уже идёт или вот-вот начнётся` : "просроченных доплат и должников в стартующих группах нет"} />
        </div>
        <Table head={["Студент", "Состав", "Сумма", "Внесено", "Должен", "Доплатит до", "Группа", "Оформлен"]} empty="Долгов нет: все заказы оплачены полностью">
          {rows.map(({ s, st, group, due, risk, late, rank }) => {
            // Whole calendar days until the first lesson, the same way the warning counts them.
            const days = group ? Math.round((Date.parse(`${todayLocal(group.firstLessonAt)}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / DAY) : null;
            return (
              <tr key={s.id} className={rank <= URGENT_RANK ? "bg-red-50/40 hover:bg-red-50/70" : "hover:bg-gray-50"}>
                <Td><Link href={`/dashboard/sales/${s.id}`} className="font-medium hover:underline">{s.student.name}</Link><div className="text-xs text-gray-500">{s.student.phone}</div></Td>
                <Td className="text-gray-600">{s.packageName ?? contentsText(s)}<div className="text-xs text-gray-400">{s.branch?.name}</div></Td>
                <Td>{fmtMoney(s.amount)}</Td>
                <Td>{fmtMoney(st.paid)}</Td>
                <Td className="font-semibold text-red-700">{fmtMoney(st.due)}</Td>
                <Td>
                  {s.dueDay ? <span className="whitespace-nowrap">{dayText(s.dueDay)}</span> : <span className="text-gray-400">не указан</span>}
                  <span className="mt-0.5 flex flex-wrap gap-1">
                    {due.state === "OVERDUE" && <Badge tone="red">просрочено {due.days} дн.</Badge>}
                    {due.state === "TODAY" && <Badge tone="amber">сегодня</Badge>}
                    {late && <Badge tone="red">позже начала группы</Badge>}
                    {s.dueMoves > 0 && <Badge tone="gray">переносили {s.dueMoves}×</Badge>}
                  </span>
                </Td>
                <Td>
                  {group ? (
                    <span className="flex flex-wrap items-center gap-1.5">
                      {group.name}
                      <Badge tone={risk === "STARTED" ? "red" : risk === "SOON" ? "amber" : "gray"}>{days! <= 0 ? "занятия уже идут" : `начало через ${days} дн.`}</Badge>
                    </span>
                  ) : s.theoryFormat === "OFFLINE" ? <span className="text-gray-400">не в группе</span> : "—"}
                </Td>
                <Td className="whitespace-nowrap text-gray-500">{fmtDate(s.createdAt)} · {Math.floor((now.getTime() - s.createdAt.getTime()) / DAY)} дн.</Td>
              </tr>
            );
          })}
        </Table>
        <p className="mt-2 text-xs text-gray-500">Сверху — те, с кем нужно связаться сейчас. Занятия должникам не блокируются: система только показывает долг.</p>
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

  // «Продажи»: orders made in the chosen days, by whom, and the money that came in on those days.
  const period = resolvePeriod(sp, todayLocal(now));
  const between = period.fromDay || period.toDay
    ? { ...(period.fromDay ? { gte: parseLocal(period.fromDay, "00:00") } : {}), ...(period.toDay ? { lt: parseLocal(addDays(period.toDay, 1), "00:00") } : {}) }
    : undefined;
  const canPick = viewer.role !== "SALES";
  const staff = canPick
    ? await prisma.user.findMany({ where: { OR: [{ role: { in: ["ADMIN", "BRANCH_MANAGER", "SALES"] } }, { sales: { some: salesScope } }] }, select: { id: true, name: true, email: true }, orderBy: { name: "asc" } })
    : [];
  // "none" — orders nobody sold: the client came by themselves.
  const managerId = canPick && typeof sp.manager === "string" && (sp.manager === NO_SELLER || staff.some((u) => u.id === sp.manager)) ? sp.manager : "";
  /** The filter as it stands in the data: a user's id, null for "nobody sold", undefined for no filter. */
  const sellerKey = managerId === NO_SELLER ? null : managerId || undefined;
  // The school, the online branch and the autodrom are different sources of money: each gets its own line.
  const places = await prisma.branch.findMany({ where: sellBranchScope(viewer), select: { id: true, name: true, online: true, autodrom: true }, orderBy: [{ autodrom: "asc" }, { online: "asc" }, { name: "asc" }] });
  const branchId = typeof sp.branch === "string" && places.some((b) => b.id === sp.branch) ? sp.branch : "";
  const who = sellerKey !== undefined ? { managerId: sellerKey } : {};
  const where = branchId ? { branchId } : {};
  const inPeriod = between ? { createdAt: between } : {};
  const LIMIT = 500;

  const [sales, orders, money, classRefunds] = await Promise.all([
    prisma.sale.findMany({ where: { AND: [salesScope, who, where, inPeriod] }, include, orderBy: { createdAt: "desc" }, take: LIMIT + 1 }),
    // Everybody's orders of the period, by manager and branch: each table stays whole when the other filter is on.
    prisma.sale.groupBy({ by: ["managerId", "branchId"], where: { AND: [salesScope, inPeriod, { cancelledAt: null }] }, _count: { _all: true }, _sum: { amount: true } }),
    prisma.payment.findMany({ where: { cancelledAt: null, ...inPeriod, sale: salesScope }, select: { amount: true, sale: { select: { managerId: true, branchId: true } } } }),
    viewer.role === "ADMIN" ? prisma.refund.aggregate({ where: inPeriod, _sum: { amount: true } }) : null,
  ]);

  const nameOf = (id: string | null) => (id && id !== NO_SELLER ? (staff.find((u) => u.id === id)?.name ?? staff.find((u) => u.id === id)?.email ?? "—") : "без менеджера");
  interface Line { id: string | null; count: number; amount: number; received: number }
  const sumUp = (list: Line[]) => list.reduce((t, m) => ({ count: t.count + m.count, amount: t.amount + m.amount, received: t.received + m.received }), { count: 0, amount: 0, received: 0 });
  /** Orders and money grouped by one key, with the other filter applied. */
  const group = (key: "managerId" | "branchId", other: "managerId" | "branchId", only: string | null | undefined) => {
    const map = new Map<string, Line>();
    const row = (id: string | null) => {
      const k = id ?? "";
      if (!map.has(k)) map.set(k, { id, count: 0, amount: 0, received: 0 });
      return map.get(k)!;
    };
    for (const o of orders) if (only === undefined || o[other] === only) { const l = row(o[key]); l.count += o._count._all; l.amount += o._sum.amount ?? 0; }
    for (const p of money) if (only === undefined || p.sale[other] === only) row(p.sale[key]).received += p.amount;
    return [...map.values()];
  };
  const managers = group("managerId", "branchId", branchId || undefined).sort((a, b) => b.received - a.received || b.amount - a.amount);
  const byBranch = group("branchId", "managerId", sellerKey);
  const total = sumUp(sellerKey !== undefined ? managers.filter((m) => m.id === sellerKey) : managers);
  const refunded = money.filter((p) => p.amount < 0 && (sellerKey === undefined || p.sale.managerId === sellerKey) && (!branchId || p.sale.branchId === branchId)).reduce((n, p) => n - p.amount, 0);
  // Branch lines in a fixed order: the schools, the online branches, then the autodrom; empty ones are shown too.
  const lineOf = (id: string) => byBranch.find((l) => l.id === id) ?? { id, count: 0, amount: 0, received: 0 };
  const strays = byBranch.filter((l) => !l.id || !places.some((b) => b.id === l.id));
  const branchName = (id: string) => places.find((b) => b.id === id)?.name ?? "—";

  const keep = { ...(period.key === "custom" ? { ...(period.fromDay ? { from: period.fromDay } : {}), ...(period.toDay ? { to: period.toDay } : {}) } : period.key !== "month" ? { period: period.key } : {}), ...(managerId ? { manager: managerId } : {}), ...(branchId ? { branch: branchId } : {}) };
  const href = (patch: Record<string, string>, drop: string[] = []) => {
    const q = new URLSearchParams(Object.entries({ ...keep, ...patch }).filter(([k, v]) => v && !drop.includes(k)));
    return `/dashboard/sales${q.size ? `?${q}` : ""}`;
  };
  const hidden = (skip: string[]) => Object.entries(keep).filter(([k]) => !skip.includes(k)).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />);
  const dateCls = "w-40 rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-sm outline-none focus:border-gray-900";
  const suffix = `${period.label}${branchId ? ` · ${branchName(branchId)}` : ""}${managerId ? ` · ${nameOf(managerId)}` : ""}`;

  return (
    <>
      {header}{tabs}
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="inline-flex flex-wrap rounded-xl bg-gray-100 p-1">
          {PERIODS.map(([k, label]) => (
            <Link key={k} href={href(k === "month" ? {} : { period: k }, k === "month" ? ["period", "from", "to"] : ["from", "to"])} className={`rounded-lg px-3 py-1 text-sm font-medium ${period.key === k ? "bg-white text-gray-900 shadow-sm" : "text-gray-600 hover:text-gray-900"}`}>{label}</Link>
          ))}
        </div>
        <form method="get" action="/dashboard/sales" className="flex flex-wrap items-center gap-1.5 text-sm text-gray-500">
          {hidden(["period", "from", "to"])}
          <span>с</span>
          <DateInput name="from" defaultValue={period.key === "custom" ? period.fromDay : ""} autoSubmit aria-label="С какого дня" placeholder="дата" className={dateCls} />
          <span>по</span>
          <DateInput name="to" defaultValue={period.key === "custom" ? period.toDay : ""} autoSubmit aria-label="По какой день" placeholder="дата" className={dateCls} />
        </form>
        {canPick && (
          <form method="get" action="/dashboard/sales">
            {hidden(["manager"])}
            <Select name="manager" defaultValue={managerId} autoSubmit aria-label="Менеджер" className="w-52 rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-sm outline-none focus:border-gray-900" options={[{ value: "", label: "Все менеджеры" }, ...staff.map((u) => ({ value: u.id, label: u.name ?? u.email ?? "—" })), { value: NO_SELLER, label: "Без менеджера — пришли сами" }]} />
          </form>
        )}
        {places.length > 1 && (
          <form method="get" action="/dashboard/sales">
            {hidden(["branch"])}
            <Select name="branch" defaultValue={branchId} autoSubmit aria-label="Филиал" className="w-44 rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-sm outline-none focus:border-gray-900" options={[{ value: "", label: "Все филиалы" }, ...places.map((b) => ({ value: b.id, label: b.name }))]} />
          </form>
        )}
        {(period.key !== "month" || managerId || branchId) && <Link href="/dashboard/sales" className="text-sm text-gray-500 underline">Сбросить</Link>}
      </div>

      <div className={`mb-6 grid gap-4 sm:grid-cols-2 ${viewer.role === "ADMIN" ? "xl:grid-cols-4" : "xl:grid-cols-3"}`}>
        <Stat label={`Заказов · ${suffix}`} value={total.count} hint="оформлено в эти дни, без отменённых" />
        <Stat label="На сумму" value={fmtMoney(total.amount)} hint={total.count ? `средний заказ ${fmtMoney(Math.round(total.amount / total.count))}` : "сумма оформленных заказов"} />
        <Stat label="Получено денег" value={fmtMoney(total.received)} hint="оплаты и предоплаты, пришедшие в эти дни, за вычетом возвратов" />
        {viewer.role === "ADMIN" && <Stat label="Возвраты" value={fmtMoney(refunded + (managerId || branchId ? 0 : (classRefunds?._sum.amount ?? 0)))} hint="возвраты денег за эти дни" />}
      </div>

      {places.length > 1 && (() => {
        const all = sumUp(byBranch);
        const line = (key: string, name: React.ReactNode, l: { count: number; amount: number; received: number }, cls = "hover:bg-gray-50") => (
          <tr key={key} className={cls}>
            <Td>{name}</Td>
            <Td className="tabular-nums">{l.count}</Td>
            <Td className="tabular-nums">{fmtMoney(l.amount)}</Td>
            <Td className="font-medium tabular-nums text-gray-900">{fmtMoney(l.received)}</Td>
            <Td className="tabular-nums text-gray-600">{all.received > 0 ? `${Math.round((l.received / all.received) * 100)}%` : "—"}</Td>
          </tr>
        );
        const branchLine = (b: (typeof places)[number]) => {
          const on = branchId === b.id;
          return line(b.id, (
            <>
              <Link href={on ? href({}, ["branch"]) : href({ branch: b.id })} className="font-medium text-gray-900 hover:underline">{b.name}</Link>
              <span className="ml-2 text-xs text-gray-500">{b.autodrom ? "только вождение" : b.online ? "курс, теория онлайн" : "курс, теория очно"}</span>
              {on && <span className="ml-2"><Badge tone="green">выбран</Badge></span>}
            </>
          ), lineOf(b.id), on ? "bg-emerald-50/60" : "hover:bg-gray-50");
        };
        return (
          <div className="mb-6">
            <h2 className="mb-2 text-base font-semibold text-gray-900">По филиалам · {period.label}{managerId ? ` · ${nameOf(managerId)}` : ""}</h2>
            <Table head={["Филиал", "Заказов", "На сумму", "Получено денег", "Доля в деньгах"]}>
              {places.map(branchLine)}
              {strays.length > 0 && line("stray", <span className="text-gray-500">без филиала</span>, sumUp(strays))}
              {line("all", "Всего", all, "bg-gray-50 font-semibold")}
            </Table>
          </div>
        );
      })()}

      {canPick && managers.length > 0 && (
        <div className="mb-6">
          <h2 className="mb-2 text-base font-semibold text-gray-900">По менеджерам · {period.label}{branchId ? ` · ${branchName(branchId)}` : ""}</h2>
          <Table head={["Кто продал", "Заказов", "На сумму", "Получено денег", "Доля в деньгах"]}>
            {managers.map((m) => {
              const all = managers.reduce((n, x) => n + x.received, 0);
              const on = sellerKey !== undefined && m.id === sellerKey;
              return (
                <tr key={m.id ?? "none"} className={on ? "bg-emerald-50/60" : "hover:bg-gray-50"}>
                  <Td><Link href={on ? href({}, ["manager"]) : href({ manager: m.id ?? NO_SELLER })} className="font-medium text-gray-900 hover:underline">{m.id ? nameOf(m.id) : "Без менеджера"}</Link>{!m.id && <span className="ml-2 text-xs text-gray-500">клиенты пришли сами</span>}{on && <span className="ml-2"><Badge tone="green">выбран</Badge></span>}</Td>
                  <Td className="tabular-nums">{m.count}</Td>
                  <Td className="tabular-nums">{fmtMoney(m.amount)}</Td>
                  <Td className="font-medium tabular-nums text-gray-900">{fmtMoney(m.received)}</Td>
                  <Td className="tabular-nums text-gray-600">{all > 0 ? `${Math.round((m.received / all) * 100)}%` : "—"}</Td>
                </tr>
              );
            })}
            {managers.length > 1 && (
              <tr className="bg-gray-50 font-semibold">
                <Td>Всего</Td>
                <Td className="tabular-nums">{managers.reduce((n, m) => n + m.count, 0)}</Td>
                <Td className="tabular-nums">{fmtMoney(managers.reduce((n, m) => n + m.amount, 0))}</Td>
                <Td className="tabular-nums">{fmtMoney(managers.reduce((n, m) => n + m.received, 0))}</Td>
                <Td />
              </tr>
            )}
          </Table>
          <p className="mt-2 text-xs text-gray-500">«Заказов» и «На сумму» — по дате оформления заказа; «Получено денег» — по дате платежа, поэтому остаток по заказу прошлого периода попадает сюда.</p>
        </div>
      )}

      <h2 className="mb-2 text-base font-semibold text-gray-900">Заказы · {suffix}</h2>
      <Table head={["Дата", "Студент", "Состав", "Сумма", "Оплата", "Кто продал", "Филиал"]} empty="За эти дни заказов нет — выберите другой период или «Всё время»">
        {sales.slice(0, LIMIT).map((s) => {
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
              <Td className="text-gray-600">{s.manager?.name ?? "без менеджера"}</Td>
              <Td className="text-gray-600">{s.branch?.name ?? "—"}</Td>
            </tr>
          );
        })}
      </Table>
      {sales.length > LIMIT && <p className="mt-2 text-xs text-gray-500">Показаны последние {LIMIT} заказов. Уточните период.</p>}
    </>
  );
}
