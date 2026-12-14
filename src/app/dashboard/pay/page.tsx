import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { requireSection, ROLE_LABEL } from "@/lib/lms/access";
import { fmtPct, ownShiftWindow, termsOn, type PayTerms } from "@/lib/lms/pay";
import { loadPay } from "@/lib/lms/pay-data";
import { monthRange } from "@/lib/lms/payroll";
import { addDays, fmtHours, fmtMoney, hoursNumber, timeToMinutes, todayLocal, weekdayOf, WEEKDAY_SHORT } from "@/lib/lms/time";
import { deletePayTerms, savePayTerms } from "../_actions/pay";
import { DateInput } from "../_ui/controls";
import { ActionForm, ConfirmButton, SubmitButton } from "../_ui/form";
import { fmtDay, fmtSpan, PlanBar, PlanCard } from "../_ui/pay-bits";
import { Badge, Card, Field, inputCls, PageHeader, Stat, Table, Td } from "../_ui/ui";
import { ShiftBoard, type ShiftWeek } from "./shift-board";

const termsLine = (t: PayTerms) =>
  [
    `${fmtPct(t.commissionBp)}% с продаж`,
    `смена ${fmtMoney(t.shiftRate)}/ч`,
    t.weekPlan > 0 ? `неделя: план ${fmtMoney(t.weekPlan)} → бонус ${fmtMoney(t.weekBonus)}` : "недельного плана нет",
    t.monthPlan > 0 ? `месяц: план ${fmtMoney(t.monthPlan)} → бонус ${fmtMoney(t.monthBonus)}` : "месячного плана нет",
  ].join(" · ");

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

  // The sheet covers whole weeks; a person fills in their own recent days, the administrator any day up to today.
  const own = ownShiftWindow(today);
  const workDays = branch?.workDays ?? [1, 2, 3, 4, 5, 6];
  // Newest first: the week that is running is the one people open the page for. Weeks that have not begun are left out.
  const weeks: ShiftWeek[] = m.weeks.filter((w) => w.from <= today).reverse().map((w) => ({
    title: `${fmtSpan(w.from, w.to)}${w.current ? " · эта неделя" : ""}`,
    days: Array.from({ length: 7 }, (_, i) => {
      const day = addDays(w.from, i);
      const s = view.shifts.get(day);
      return {
        day, weekday: WEEKDAY_SHORT[weekdayOf(day) - 1], label: fmtDay(day), dayOff: !workDays.includes(weekdayOf(day)),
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
            ? "Условия оплаты ещё не заданы: процент, ставка за смену и планы вносятся внизу страницы. До тех пор продажи и смены считаются, а суммы к выплате равны нулю."
            : "Условия оплаты ещё не заданы — их вносит администратор. Смены можно отмечать уже сейчас."}
        </p>
      )}

      <div className="mb-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-2xl bg-gray-900 p-5 text-white">
          <p className="text-xs font-medium uppercase tracking-wide text-white/60">Итого за {monthName}</p>
          <p className="mt-2 text-3xl font-semibold">{fmtMoney(m.total)}</p>
          <p className="mt-1 text-xs text-white/60">{m.open ? "на сегодня, месяц ещё идёт" : "месяц закрыт"}</p>
        </div>
        <Stat label="Процент с продаж" value={fmtMoney(m.commission)} hint={`${t ? `${fmtPct(t.commissionBp)}% ` : ""}от ${fmtMoney(m.sales)} · платежей: ${m.payments}`} />
        <Stat label="Смены" value={fmtMoney(m.shiftPay)} hint={`${fmtHours(m.shiftMinutes)} · смен: ${m.shiftDays}${t ? ` · ${fmtMoney(t.shiftRate)}/ч` : ""}`} />
        <Stat
          label="Бонусы за планы"
          value={fmtMoney(m.weekBonuses + m.bonus)}
          hint={`недельные ${fmtMoney(m.weekBonuses)} · месячный ${fmtMoney(m.bonus)}`}
        />
      </div>

      <div className={`mb-8 grid gap-4 ${thisWeek ? "lg:grid-cols-2" : ""}`}>
        {thisWeek && <PlanCard title="План недели" period={fmtSpan(thisWeek.from, thisWeek.to)} s={thisWeek} />}
        <PlanCard title="План месяца" period={monthName} s={m} />
      </div>

      <h2 className="mb-1 text-base font-semibold text-gray-900">Выплаты по неделям</h2>
      <p className="mb-3 text-sm text-gray-500">Неделя — с понедельника по воскресенье, считается целиком и выплачивается после её окончания. В план недели идут деньги, которые пришли в эту неделю: предоплата и остаток могут попасть в разные недели.</p>
      <Table head={["Неделя", "Пришло по продажам", "Процент", "Смены", "За смены", "Бонус недели", "К выплате"]}>
        {m.weeks.map((w) => (
          <tr key={w.from} className={w.current ? "bg-emerald-50/50" : ""}>
            <Td>
              <span className="font-medium text-gray-900">{fmtSpan(w.from, w.to)}</span>
              {w.current && <span className="ml-2"><Badge tone="green">идёт</Badge></span>}
              {!w.current && w.open && <span className="ml-2"><Badge>впереди</Badge></span>}
              {w.crossesMonth && <span className="block text-xs text-gray-400">на стыке месяцев</span>}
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
            <Td className="tabular-nums">{w.shiftMinutes > 0 ? `${hoursNumber(w.shiftMinutes)} ч` : "—"}</Td>
            <Td className="tabular-nums">{fmtMoney(w.shiftPay)}</Td>
            <Td>{w.plan === 0 ? <span className="text-gray-400">—</span> : w.reached ? <span className="font-medium text-emerald-700">+{fmtMoney(w.bonus)}</span> : <span className="text-gray-400">{w.open ? "пока нет" : "нет"}</span>}</Td>
            <Td className="text-base font-semibold tabular-nums text-gray-900">{fmtMoney(w.total)}</Td>
          </tr>
        ))}
      </Table>
      <p className="mb-8 mt-2 text-sm text-gray-500">
        Бонус месяца{m.plan > 0 ? ` (${fmtMoney(m.bonusSize)} за план ${fmtMoney(m.plan)})` : ""} считается по деньгам с 1-го по последнее число и добавляется после закрытия месяца.
        {m.weeks.some((w) => w.crossesMonth) && " Неделя на стыке месяцев выплачивается целиком; в итог месяца входят процент и смены только за его дни, а бонус такой недели — в тот месяц, где она заканчивается."}
      </p>

      <h2 className="mb-1 text-base font-semibold text-gray-900">Смены</h2>
      <p className="mb-3 text-sm text-gray-500">
        Включите день и потяните края полосы: с какого по какое время шла смена. Выходные филиала отмечаются так же.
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
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <Card title={`Условия оплаты · ${name}`}>
            <ActionForm action={savePayTerms}>
              <input type="hidden" name="userId" value={person.id} />
              <Field label="Действуют с" hint="с этого дня считаются процент, ставка и планы; прежние условия остаются для более ранних дней">
                <DateInput name="fromDay" defaultValue={latest ? today : `${today.slice(0, 7)}-01`} required />
              </Field>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Процент с продаж, %" hint="с каждого платежа: и с предоплаты, и с остатка">
                  <input name="commission" inputMode="decimal" defaultValue={latest ? fmtPct(latest.commissionBp) : "6"} className={inputCls} />
                </Field>
                <Field label="Ставка за час смены, ₸">
                  <input name="shiftRate" inputMode="numeric" defaultValue={latest?.shiftRate ?? ""} placeholder="0" className={inputCls} />
                </Field>
                <Field label="План недели, ₸" hint="сколько денег должно прийти с понедельника по воскресенье">
                  <input name="weekPlan" inputMode="numeric" defaultValue={latest?.weekPlan || ""} placeholder="без плана" className={inputCls} />
                </Field>
                <Field label="Бонус за неделю, ₸">
                  <input name="weekBonus" inputMode="numeric" defaultValue={latest?.weekBonus || ""} placeholder="0" className={inputCls} />
                </Field>
                <Field label="План месяца, ₸" hint="с 1-го по последнее число">
                  <input name="monthPlan" inputMode="numeric" defaultValue={latest?.monthPlan || ""} placeholder="без плана" className={inputCls} />
                </Field>
                <Field label="Бонус за месяц, ₸">
                  <input name="monthBonus" inputMode="numeric" defaultValue={latest?.monthBonus || ""} placeholder="0" className={inputCls} />
                </Field>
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
      ) : t ? (
        <Card title="Мои условия">
          <p className="text-sm text-gray-700">{termsLine(t)}</p>
          <p className="mt-1 text-xs text-gray-500">Действуют с {fmtDay(t.fromDay)} {t.fromDay.slice(0, 4)}. Меняет администратор.</p>
        </Card>
      ) : null}
    </>
  );
}
