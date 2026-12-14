import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { requireSection, ROLE_LABEL } from "@/lib/lms/access";
import { fmtPct, hourRate, isHoliday, monthDays, monthNorm, ownShiftWindow, termsOn, type PayPlan, type PayTerms } from "@/lib/lms/pay";
import { loadPay, type PayoutRow } from "@/lib/lms/pay-data";
import { monthRange } from "@/lib/lms/payroll";
import { addDays, fmtHours, fmtMoney, hoursNumber, timeToMinutes, todayLocal, weekdayOf, WEEKDAY_SHORT } from "@/lib/lms/time";
import { addPayout, deletePayout, deletePayTerms, savePayPlan, savePayTerms } from "../_actions/pay";
import { DateInput } from "../_ui/controls";
import { ActionForm, ConfirmButton, SubmitButton } from "../_ui/form";
import { fmtDay, fmtSpan, PlanBar, PlanCard, planReward } from "../_ui/pay-bits";
import { Badge, Card, Field, inputCls, PageHeader, Stat, Table, Td } from "../_ui/ui";
import { ShiftBoard, type ShiftWeek } from "./shift-board";

/** [1,2,3,4,5,6] → «Пн–Сб»; [1,3,5] → «Пн, Ср, Пт». */
function daysLine(days: number[]): string {
  const d = [...days].sort();
  const run = d.length > 2 && d.every((x, i) => i === 0 || x === d[i - 1] + 1);
  return run ? `${WEEKDAY_SHORT[d[0] - 1]}–${WEEKDAY_SHORT[d[d.length - 1] - 1]}` : d.map((x) => WEEKDAY_SHORT[x - 1]).join(", ");
}

const termsLine = (t: PayTerms) =>
  [
    `${fmtPct(t.commissionBp)}% с продаж`,
    t.salary > 0 ? `оклад ${fmtMoney(t.salary)} за полный месяц смен (${hoursNumber(t.normMinutes)} ч, ${daysLine(t.normDays)})` : "оклада за смены нет",
  ].join(" · ");

const smallInput = "w-32 rounded-lg border border-gray-300 bg-white px-2.5 py-1.5 text-sm outline-none focus:border-gray-900";

/** What was handed over for a period, what is left, and — for the administrator — the form to record a payout. */
function Payouts({ admin, userId, period, total, closed, rows, today }: { admin: boolean; userId: string; period: string; total: number; closed: boolean; rows: PayoutRow[]; today: string }) {
  const paid = rows.reduce((sum, r) => sum + r.amount, 0);
  const left = total - paid;
  return (
    <div className="flex min-w-44 flex-col gap-1 text-sm">
      {rows.map((r) => (
        <div key={r.id} className="flex items-center justify-between gap-2">
          <span><span className="font-medium tabular-nums text-gray-900">{fmtMoney(r.amount)}</span> <span className="text-xs text-gray-500">· {fmtDay(r.paidDay)}{r.note ? ` · ${r.note}` : ""}</span></span>
          {admin && (
            <ActionForm action={deletePayout} className="shrink-0">
              <input type="hidden" name="id" value={r.id} />
              <ConfirmButton confirmLabel="Убрать?">×</ConfirmButton>
            </ActionForm>
          )}
        </div>
      ))}
      {paid > 0 && (left === 0 ? <span><Badge tone="green">выплачено полностью</Badge></span>
        : left > 0 ? <span className="text-xs text-amber-700">осталось {fmtMoney(left)}{closed ? "" : " на сегодня"}</span>
        : <span className="text-xs text-gray-500">выплачено на {fmtMoney(-left)} больше</span>)}
      {paid === 0 && !admin && <span className="text-xs text-gray-400">{closed && total > 0 ? "ещё не выплачено" : "—"}</span>}
      {admin && (
        <details className="text-xs">
          <summary className="cursor-pointer font-medium text-gray-700 underline hover:text-gray-900">{paid > 0 ? "Ещё выплата" : "Отметить выплату"}</summary>
          <ActionForm action={addPayout} resetOnSuccess className="mt-2 flex flex-col gap-2">
            <input type="hidden" name="userId" value={userId} />
            <input type="hidden" name="period" value={period} />
            <input name="amount" inputMode="numeric" defaultValue={left > 0 ? left : ""} placeholder="Сумма, ₸" aria-label="Сумма выплаты" className={smallInput} />
            <DateInput name="paidDay" defaultValue={today} max={today} aria-label="Дата выплаты" className={smallInput} />
            <input name="note" placeholder="Заметка (необязательно)" aria-label="Заметка" className={`${smallInput} w-44`} />
            <div><SubmitButton>Записать</SubmitButton></div>
          </ActionForm>
        </details>
      )}
    </div>
  );
}

/** One period's plan as a row of the administrator's table: empty = no plan for that period. */
function PlanRow({ userId, period, label, plan, month }: { userId: string; period: string; label: React.ReactNode; plan: PayPlan | undefined; month?: boolean }) {
  return (
    <ActionForm action={savePayPlan} className="flex flex-wrap items-end gap-2 border-b border-gray-100 py-3 last:border-0">
      <input type="hidden" name="userId" value={userId} />
      <input type="hidden" name="period" value={period} />
      <div className="w-36 pb-1.5 text-sm font-medium text-gray-900">{label}</div>
      <label className="flex flex-col gap-1 text-xs text-gray-500">План, ₸
        <input name="target" inputMode="numeric" defaultValue={plan?.target || ""} placeholder="без плана" className={smallInput} />
      </label>
      {month && (
        <label className="flex flex-col gap-1 text-xs text-gray-500">Процент при выполнении, %
          <input name="raised" inputMode="decimal" defaultValue={plan?.raisedBp ? fmtPct(plan.raisedBp) : ""} placeholder="не меняется" className={smallInput} />
        </label>
      )}
      <label className="flex flex-col gap-1 text-xs text-gray-500">Бонус деньгами, ₸
        <input name="cashBonus" inputMode="numeric" defaultValue={plan?.cashBonus || ""} placeholder="0" className={smallInput} />
      </label>
      <SubmitButton variant="secondary">Сохранить</SubmitButton>
    </ActionForm>
  );
}

export default async function PayPage({ searchParams }: PageProps<"/dashboard/pay">) {
  const viewer = await requireSection("pay");
  const sp = await searchParams;
  const admin = viewer.role === "ADMIN";
  const today = todayLocal();

  const staff = admin
    ? await prisma.user.findMany({ where: { role: { in: ["BRANCH_MANAGER", "SALES"] } }, select: { id: true, name: true, email: true, role: true, branchId: true }, orderBy: [{ role: "asc" }, { name: "asc" }] })
    : [];
  const person = admin ? (staff.find((u) => u.id === sp.user) ?? staff[0] ?? null) : { id: viewer.id, name: viewer.name, email: viewer.email, role: viewer.role, branchId: viewer.branchId };

  if (!person) {
    return (
      <>
        <PageHeader title="Зарплата" subtitle="Процент с продаж, смены и бонусы сотрудников" />
        <Card><p className="text-sm text-gray-600">Здесь появятся менеджеры филиалов и менеджеры по продажам. Пока их нет — добавьте сотрудника в разделе <Link href="/dashboard/staff" className="font-medium underline">«Сотрудники»</Link>.</p></Card>
      </>
    );
  }

  const range = monthRange(typeof sp.month === "string" ? sp.month : undefined);
  const [view, branch] = await Promise.all([
    loadPay(person.id, range.key, today),
    person.branchId ? prisma.branch.findUnique({ where: { id: person.branchId }, select: { name: true, opensAt: true, closesAt: true, workDays: true } }) : null,
  ]);
  const m = view.month;
  const t = view.current;
  const link = (month: string, user = person.id) => `/dashboard/pay?month=${month}${admin ? `&user=${user}` : ""}`;
  const thisWeek = m.weeks.find((w) => w.current) ?? null;
  const monthName = range.label.replace(/\s*г\.$/, "");
  const name = person.name ?? person.email ?? "—";

  // The sheet goes by the month's pay weeks; a person fills in their own recent days, the administrator any day up to today.
  const own = ownShiftWindow(today);
  const workDays = branch?.workDays ?? [1, 2, 3, 4, 5, 6];
  // Newest first: the week that is running is the one people open the page for. Weeks that have not begun are left out.
  const weeks: ShiftWeek[] = m.weeks.filter((w) => w.from <= today).reverse().map((w) => ({
    title: `${fmtSpan(w.from, w.to)}${w.current ? " · эта неделя" : ""}`,
    days: Array.from({ length: Number(w.to.slice(8)) - Number(w.from.slice(8)) + 1 }, (_, i) => {
      const day = addDays(w.from, i);
      const s = view.shifts.get(day);
      return {
        day, weekday: WEEKDAY_SHORT[weekdayOf(day) - 1], label: fmtDay(day), dayOff: !workDays.includes(weekdayOf(day)), holiday: isHoliday(day),
        otherMonth: day.slice(0, 7) !== m.key, today: day === today,
        locked: day > today ? "ещё не наступил" : !admin && day < own.from ? "закрыт" : null,
        shift: s ? [s.fromMin, s.toMin] : null,
      };
    }),
  }));
  const usual: [number, number] = branch ? [timeToMinutes(branch.opensAt), timeToMinutes(branch.closesAt)] : [9 * 60, 18 * 60];
  const monthRows = view.payments.filter((p) => p.day.slice(0, 7) === m.key);
  const latest = view.terms.at(-1) ?? null;
  const inForce = termsOn(view.terms, today);

  const norm = t && t.salary > 0 ? monthNorm(t, m.key) : null;
  const rate = Math.round(hourRate(t, m.key));
  const baseBp = t?.commissionBp ?? 0;
  const raise = { bp: m.raisedBp, baseBp, size: m.raiseSize };
  const planFor = (period: string) => view.plans.find((p) => p.period === period);
  const paidFor = (period: string) => view.payouts.filter((p) => p.period === period);
  const paidTotal = view.payouts.reduce((sum, p) => sum + p.amount, 0);
  const monthEndRows = paidFor(m.key);
  const formDays = latest?.normDays ?? workDays;
  // Holidays that fall on a day of the norm this month: they make the month's norm shorter.
  const holidays: string[] = [];
  if (t) for (let d = monthDays(m.key).first; d <= monthDays(m.key).last; d = addDays(d, 1)) if (isHoliday(d) && t.normDays.includes(weekdayOf(d))) holidays.push(fmtDay(d));

  return (
    <>
      <PageHeader
        title={admin ? "Зарплата" : "Моя зарплата"}
        subtitle={<>{name} · {ROLE_LABEL[person.role]}{branch ? ` · ${branch.name}` : ""}</>}
        actions={
          <div className="flex items-center gap-1 rounded-xl border border-gray-200 bg-white p-1">
            <Link href={link(range.prev)} aria-label="Предыдущий месяц" className="rounded-lg p-1.5 text-gray-600 hover:bg-gray-100"><ChevronLeft size={18} /></Link>
            <span className="min-w-36 px-2 text-center text-sm font-medium capitalize">{monthName}</span>
            <Link href={link(range.next)} aria-label="Следующий месяц" className="rounded-lg p-1.5 text-gray-600 hover:bg-gray-100"><ChevronRight size={18} /></Link>
          </div>
        }
      />

      {admin && staff.length > 1 && (
        <div className="mb-6 inline-flex flex-wrap rounded-xl bg-gray-100 p-1">
          {staff.map((u) => (
            <Link key={u.id} href={link(range.key, u.id)} className={`rounded-lg px-4 py-1.5 text-sm font-medium ${u.id === person.id ? "bg-white shadow-sm" : "text-gray-600 hover:text-gray-900"}`}>
              {u.name ?? u.email}
            </Link>
          ))}
        </div>
      )}

      {!t && (
        <p className="mb-6 rounded-2xl border border-amber-200 bg-amber-50 px-5 py-4 text-sm text-amber-900">
          {admin
            ? "Условия оплаты ещё не заданы: процент с продаж и оклад за смены вносятся внизу страницы. До тех пор продажи и смены считаются, а суммы к выплате равны нулю."
            : "Условия оплаты ещё не заданы — их вносит администратор. Смены можно отмечать уже сейчас."}
        </p>
      )}

      <div className="mb-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-2xl bg-gray-900 p-5 text-white">
          <p className="text-xs font-medium uppercase tracking-wide text-white/60">Итого за {monthName}</p>
          <p className="mt-2 text-3xl font-semibold">{fmtMoney(m.total)}</p>
          <p className="mt-1 text-xs text-white/60">{m.open ? "на сегодня, месяц ещё идёт" : "месяц закрыт"}{paidTotal > 0 ? ` · выплачено ${fmtMoney(paidTotal)}` : ""}</p>
        </div>
        <Stat label="Процент с продаж" value={fmtMoney(m.commission)} hint={`${t ? `${fmtPct(t.commissionBp)}% ` : ""}от ${fmtMoney(m.sales)} · платежей: ${m.payments}`} />
        <Stat
          label="Смены"
          value={fmtMoney(m.shiftPay)}
          hint={`${fmtHours(m.shiftMinutes)} · смен: ${m.shiftDays}${norm ? ` из ${norm.shifts} по норме · ≈ ${fmtMoney(rate)}/ч` : ""}`}
        />
        <Stat
          label="Бонусы за планы"
          value={fmtMoney(m.weekBonuses + m.monthEnd)}
          hint={`недельные ${fmtMoney(m.weekBonuses)} · за месяц ${fmtMoney(m.monthEnd)}`}
        />
      </div>

      <div className={`mb-8 grid gap-4 ${thisWeek ? "lg:grid-cols-2" : ""}`}>
        {thisWeek && <PlanCard title="План недели" period={fmtSpan(thisWeek.from, thisWeek.to)} s={thisWeek} empty={admin ? "План на эту неделю не задан — его можно внести ниже, в «Планах и бонусах»" : "План на эту неделю пока не задан"} />}
        <PlanCard title="План месяца" period={monthName} s={m} raise={raise} empty={admin ? "План на этот месяц не задан — его можно внести ниже" : "План на этот месяц пока не задан"} />
      </div>

      <h2 className="mb-1 text-base font-semibold text-gray-900">Выплаты по неделям</h2>
      <p className="mb-3 text-sm text-gray-500">Месяц делится на четыре недели выплат: 1–7, 8–14, 15–21 и с 22-го до конца месяца. Неделя выплачивается после её окончания. В план недели идут деньги, которые пришли в эти дни: предоплата и остаток могут попасть в разные недели, но в один месяц.</p>
      <Table head={["Неделя", "Пришло по продажам", "Процент", "Смены", "Бонус недели", "К выплате", "Выплачено"]}>
        {m.weeks.map((w) => (
          <tr key={w.from} className={w.current ? "bg-emerald-50/50" : ""}>
            <Td>
              <span className="font-medium text-gray-900">{fmtSpan(w.from, w.to)}</span>
              {w.current && <span className="ml-2"><Badge tone="green">идёт</Badge></span>}
              {!w.current && w.open && <span className="ml-2"><Badge>впереди</Badge></span>}
            </Td>
            <Td>
              <span className="tabular-nums">{fmtMoney(w.sales)}</span>
              {w.plan > 0 && (
                <span className="mt-1 block w-36">
                  <PlanBar small value={w.sales} plan={w.plan} />
                  <span className="mt-0.5 block text-xs text-gray-400">план {fmtMoney(w.plan)}</span>
                </span>
              )}
            </Td>
            <Td className="tabular-nums">{fmtMoney(w.commission)}</Td>
            <Td className="tabular-nums">
              {fmtMoney(w.shiftPay)}
              {w.shiftMinutes > 0 && <span className="block text-xs text-gray-400">{hoursNumber(w.shiftMinutes)} ч · смен: {w.shiftDays}</span>}
            </Td>
            <Td>{w.plan === 0 ? <span className="text-gray-400">—</span> : w.reached ? <span className="font-medium text-emerald-700">+{fmtMoney(w.bonus)}</span> : <span className="text-gray-400">{w.open ? "пока нет" : "нет"}</span>}</Td>
            <Td className="text-base font-semibold tabular-nums text-gray-900">{fmtMoney(w.total)}</Td>
            <Td>{w.from <= today ? <Payouts admin={admin} userId={person.id} period={w.period} total={w.total} closed={!w.open} rows={paidFor(w.period)} today={today} /> : <span className="text-gray-400">—</span>}</Td>
          </tr>
        ))}
      </Table>

      {(m.plan > 0 || monthEndRows.length > 0) && (
        <div className="mt-4 flex flex-wrap items-start justify-between gap-4 rounded-2xl border border-gray-200 bg-white px-5 py-4">
          <div className="max-w-xl">
            <p className="text-sm font-semibold text-gray-900">За план месяца — в конце месяца</p>
            <p className="mt-1 text-sm text-gray-600">
              {m.plan > 0 ? <>План {fmtMoney(m.plan)}{planReward(m, raise) ? `: ${planReward(m, raise)}` : ""}. </> : null}
              {m.reached
                ? <>План выполнен{m.raise > 0 ? <> — недели выплачены по {fmtPct(baseBp)}%, разница до {fmtPct(m.raisedBp)}% со всех продаж месяца доплачивается отдельно</> : null}.</>
                : m.plan > 0 ? (m.open ? "Считается по деньгам с 1-го по последнее число; пока план не выполнен, здесь ноль." : "План не выполнен.") : null}
            </p>
            <p className="mt-2 text-xl font-semibold tabular-nums text-gray-900">{fmtMoney(m.monthEnd)}</p>
          </div>
          {(m.monthEnd > 0 || monthEndRows.length > 0) && <Payouts admin={admin} userId={person.id} period={m.key} total={m.monthEnd} closed={!m.open} rows={monthEndRows} today={today} />}
        </div>
      )}
      <p className="mb-8 mt-3 text-sm text-gray-500">Итог месяца — это четыре недели{m.plan > 0 ? " и то, что добавляет план месяца" : ""}.</p>

      <h2 className="mb-1 text-base font-semibold text-gray-900">Смены</h2>
      <p className="mb-3 text-sm text-gray-500">
        Включите день и потяните края полосы: с какого по какое время шла смена. Выходные филиала отмечаются так же.
        {norm && t ? ` Оклад ${fmtMoney(t.salary)} — это ${norm.shifts} смен по ${hoursNumber(t.normMinutes)} ч в этом месяце, то есть ≈ ${fmtMoney(rate)} за час; платится за отработанные часы.${holidays.length ? ` Праздник${holidays.length > 1 ? "и" : ""} (${holidays.join(", ")}) в норму не вход${holidays.length > 1 ? "ят" : "ит"}.` : ""}` : ""}
        {!admin && ` Свои дни можно менять с ${fmtDay(own.from)} по сегодня; более ранние правит администратор.`}
      </p>
      <div className="mb-8">
        {weeks.length > 0 ? <ShiftBoard userId={person.id} weeks={weeks} usual={usual} /> : <p className="rounded-2xl border border-gray-200 bg-white px-5 py-8 text-center text-sm text-gray-400">Этот месяц ещё не начался</p>}
      </div>

      <h2 className="mb-3 text-base font-semibold text-gray-900">Деньги по продажам за {monthName}</h2>
      <div className="mb-8">
        <Table head={["Дата", "Клиент", "Заказ", "Сумма", "Процент"]} empty="В этом месяце оплат по продажам пока нет">
          {monthRows.map((p) => (
            <tr key={p.id}>
              <Td className="whitespace-nowrap text-gray-600">{fmtDay(p.day)}</Td>
              <Td><Link href={`/dashboard/sales/${p.saleId}`} className="font-medium text-gray-900 hover:underline">{p.student}</Link></Td>
              <Td className="text-gray-600">{p.what ?? "свой набор"}</Td>
              <Td className={`tabular-nums ${p.amount < 0 ? "text-red-700" : ""}`}>{fmtMoney(p.amount)}</Td>
              <Td className={`tabular-nums ${p.commission < 0 ? "text-red-700" : "text-gray-900"}`}>{fmtMoney(p.commission)}</Td>
            </tr>
          ))}
        </Table>
      </div>

      {admin ? (
        <>
          <div className="mb-6">
            <Card title={`Планы и бонусы · ${monthName}`}>
              <p className="mb-1 text-sm text-gray-500">План задаётся на каждый период отдельно и сам на следующий не переносится: неделя или месяц без плана — без бонуса. За неделю бонус платится деньгами; за месяц можно поднять процент со всех продаж месяца, дать бонус деньгами или и то и другое.</p>
              <PlanRow userId={person.id} period={m.key} month label={<span className="capitalize">{monthName}</span>} plan={planFor(m.key)} />
              {m.weeks.map((w) => (
                <PlanRow key={w.period} userId={person.id} period={w.period} label={<>{fmtSpan(w.from, w.to)}{w.current && <span className="block text-xs font-normal text-emerald-700">эта неделя</span>}</>} plan={planFor(w.period)} />
              ))}
            </Card>
          </div>
          <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
            <Card title={`Условия оплаты · ${name}`}>
              <ActionForm action={savePayTerms}>
                <input type="hidden" name="userId" value={person.id} />
                <Field label="Действуют с" hint="с этого дня считаются процент и оклад; прежние условия остаются для более ранних дней">
                  <DateInput name="fromDay" defaultValue={latest ? today : `${today.slice(0, 7)}-01`} required />
                </Field>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Процент с продаж, %" hint="с каждого платежа: и с предоплаты, и с остатка">
                    <input name="commission" inputMode="decimal" defaultValue={latest ? fmtPct(latest.commissionBp) : "6"} className={inputCls} />
                  </Field>
                  <Field label="Оклад за полный месяц смен, ₸" hint="платится по отработанным часам: час стоит оклад ÷ часы месяца по норме">
                    <input name="salary" inputMode="numeric" defaultValue={latest?.salary || ""} placeholder="0" className={inputCls} />
                  </Field>
                  <Field label="Часов в смене" hint="норма одной смены; 31 декабря, 1 января и 8 марта в норму не входят">
                    <input name="normHours" inputMode="decimal" defaultValue={latest ? hoursNumber(latest.normMinutes) : hoursNumber(usual[1] - usual[0])} className={inputCls} />
                  </Field>
                  <fieldset className="flex flex-col gap-1.5">
                    <legend className="mb-1.5 text-sm font-medium text-gray-700">Рабочие дни по норме</legend>
                    <div className="flex flex-wrap gap-1.5">
                      {WEEKDAY_SHORT.map((wd, i) => (
                        <label key={wd} className="cursor-pointer">
                          <input type="checkbox" name="normDays" value={i + 1} defaultChecked={formDays.includes(i + 1)} className="peer sr-only" />
                          <span className="inline-flex h-9 w-10 items-center justify-center rounded-lg border border-gray-300 bg-white text-sm text-gray-600 peer-checked:border-gray-900 peer-checked:bg-gray-900 peer-checked:font-medium peer-checked:text-white peer-focus-visible:ring-2 peer-focus-visible:ring-gray-900/30">{wd}</span>
                        </label>
                      ))}
                    </div>
                  </fieldset>
                </div>
                <div><SubmitButton>Сохранить условия</SubmitButton></div>
              </ActionForm>
            </Card>
            <Card title="Как менялись условия" className="h-fit">
              {view.terms.length === 0 ? (
                <p className="text-sm text-gray-500">Условий ещё нет.</p>
              ) : (
                <ul className="flex flex-col gap-3">
                  {[...view.terms].reverse().map((row) => (
                    <li key={row.id} className="flex items-start justify-between gap-3">
                      <div>
                        <p className="text-sm font-medium text-gray-900">с {fmtDay(row.fromDay)} {row.fromDay.slice(0, 4)}{row === inForce ? <span className="ml-2"><Badge tone="green">действуют</Badge></span> : row.fromDay > today ? <span className="ml-2"><Badge>впереди</Badge></span> : null}</p>
                        <p className="text-sm text-gray-600">{termsLine(row)}</p>
                      </div>
                      <ActionForm action={deletePayTerms} className="shrink-0">
                        <input type="hidden" name="id" value={row.id} />
                        <ConfirmButton>Удалить</ConfirmButton>
                      </ActionForm>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>
        </>
      ) : t ? (
        <Card title="Мои условия">
          <p className="text-sm text-gray-700">{termsLine(t)}</p>
          <p className="mt-1 text-xs text-gray-500">Действуют с {fmtDay(t.fromDay)} {t.fromDay.slice(0, 4)}. Меняет администратор.</p>
        </Card>
      ) : null}
    </>
  );
}
