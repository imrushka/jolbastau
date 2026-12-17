import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { canSee, canSellFor, requireSection } from "@/lib/lms/access";
import { CERT_LABEL, certState, contentsText, ORDER_STATUS_LABEL, orderState, parsePrices, PAY_METHODS } from "@/lib/lms/pricing";
import { dayText, dueState, groupRisk } from "@/lib/lms/due";
import { fits, type DayPattern, type WishLang } from "@/lib/lms/group-match";
import { groupOffers, offerText, offerWhen } from "@/lib/lms/group-pool";
import { sellableBranches } from "@/lib/lms/order-view";
import { fmtDate, fmtDateTime, fmtMoney, todayLocal } from "@/lib/lms/time";
import { NO_SELLER, NO_SELLER_LABEL, SELLER_ROLES } from "@/lib/lms/seller";
import { addPayment, cancelSale, markOrder, moveDueDay, seatFromOrder, setOrderDate, setOrderPeople, undoPayment, updateOrder } from "../../_actions/orders";
import { DateInput, Select } from "../../_ui/controls";
import { ActionForm, ConfirmButton, SubmitButton } from "../../_ui/form";
import { Badge, Card, Field, inputCls, PageHeader } from "../../_ui/ui";
import { OrderFields } from "../order-fields";
import { PayFields } from "./pay-fields";

const STATUS_TONE = { CANCELLED: "gray", UNPAID: "red", PREPAID: "amber", PAID: "green" } as const;
const METHOD = Object.fromEntries(PAY_METHODS) as Record<string, string>;

export default async function OrderPage({ params }: PageProps<"/dashboard/sales/[id]">) {
  const { id } = await params;
  const viewer = await requireSection("sales");
  const sale = await prisma.sale.findUnique({
    where: { id },
    include: {
      student: { include: { memberships: { where: { leftAt: null }, include: { group: true } } } },
      branch: true, priceList: true, manager: { select: { name: true } },
      lead: { select: { id: true, number: true, responsibleId: true, groupWish: true, stage: { select: { name: true } }, responsible: { select: { name: true, email: true } } } },
      payments: { include: { author: { select: { name: true } } }, orderBy: { createdAt: "asc" } },
    },
  });
  if (!sale) notFound();
  if (viewer.role === "BRANCH_MANAGER" && !(sale.branch && canSellFor(viewer, sale.branch))) notFound();
  if (viewer.role === "SALES" && sale.managerId !== viewer.id) notFound();

  const state = orderState(sale);
  const cert = certState(sale, state.status, sale.branch?.certDays ?? 75);
  const group = sale.student.memberships[0]?.group ?? null;
  const payable = state.status === "UNPAID" || state.status === "PREPAID";
  const canCancel = (viewer.role === "ADMIN" || viewer.role === "BRANCH_MANAGER") && state.status !== "CANCELLED";
  // Hand-priced orders and payments dated in the past: for those who answer for the branch.
  const canBackfill = viewer.role === "ADMIN" || viewer.role === "BRANCH_MANAGER";
  // A paid order is closed for sellers; a record entered afterwards can still be corrected by those who answer for the branch.
  const editable = payable || (state.status === "PAID" && canBackfill);
  const dateCls = "rounded-lg border border-gray-300 bg-white px-2 py-1 text-xs";
  const today = todayLocal();
  // «Доплатит до»: an offline course is paid by the start of the client's group, while that start is still ahead.
  const due = dueState({ due: state.status === "CANCELLED" ? 0 : state.due, dueDay: sale.dueDay }, today);
  const groupDay = sale.theoryFormat === "OFFLINE" && group ? todayLocal(group.firstLessonAt) : null;
  const capDay = groupDay && groupDay >= today ? groupDay : null;
  const risk = state.due > 0 && state.status !== "CANCELLED" ? groupRisk(groupDay, today) : null;
  const workDays = sale.branch?.workDays ?? [1, 2, 3, 4, 5, 6, 7];
  // An offline course whose student sits in no group: a seat can be taken right here, once something is paid.
  const seatable = sale.theoryFormat === "OFFLINE" && state.status !== "CANCELLED" && !group && !!sale.branchId;
  const wish = sale.lead?.groupWish && !sale.lead.groupWish.closedAt ? { days: sale.lead.groupWish.days as DayPattern[], fromMin: sale.lead.groupWish.fromMin, toMin: sale.lead.groupWish.toMin, lang: sale.lead.groupWish.lang as WishLang } : null;
  const offers = seatable ? (await groupOffers(prisma, { branchId: sale.branchId! })).filter((g) => g.seatsLeft > 0).map((g) => ({ ...g, suits: wish ? fits(wish, g) : false })).sort((a, b) => Number(b.suits) - Number(a.suits)) : [];

  // Who sold and who looks after the deal can be corrected afterwards — on any order, also a paid or cancelled one —
  // by the administrator only: the share of every payment moves with the seller.
  const staff = viewer.role === "ADMIN"
    ? await prisma.user.findMany({ where: { role: { in: ["ADMIN", "BRANCH_MANAGER", "SALES"] } }, select: { id: true, name: true, email: true, role: true }, orderBy: { name: "asc" } })
    : [];
  const person = (u: { id: string; name: string | null; email: string | null }) => ({ value: u.id, label: u.name ?? u.email ?? "—" });
  const sellers = staff.filter((u) => (SELLER_ROLES as readonly string[]).includes(u.role) || u.id === sale.managerId).map(person);

  // Editing: an order with money on it keeps its price version; an unpaid one follows the branch's current prices.
  let branches = editable && sale.branch ? (await sellableBranches(viewer)).filter((b) => b.id === sale.branchId) : [];
  if (editable && sale.branch && state.paid > 0 && sale.priceList) {
    branches = [{ id: sale.branch.id, name: sale.branch.name, online: sale.branch.online, autodrom: sale.branch.autodrom, workDays: sale.branch.workDays, maxDiscountPct: sale.branch.maxDiscountPct, prices: parsePrices(sale.priceList.data), since: fmtDate(sale.priceList.createdAt) }];
  }

  return (
    <>
      <PageHeader
        title={`Заказ · ${sale.student.name}`}
        subtitle={<>{fmtDateTime(sale.createdAt)} · {sale.branch?.name ?? "без филиала"} · {sale.manager ? `продал(а): ${sale.manager.name ?? "—"}` : "без менеджера — клиент пришёл сам"}{sale.lead && <> · {canSee(viewer, "leads") ? <Link href={`/dashboard/leads?lead=${sale.lead.id}`} className="underline">сделка #{sale.lead.number}</Link> : `сделка #${sale.lead.number}`} ({sale.lead.stage.name}){sale.lead.responsible && <>, ведёт {sale.lead.responsible.name ?? sale.lead.responsible.email}</>}</>}</>}
        actions={<Link href={`/dashboard/students/${sale.studentId}`} className="text-sm font-medium text-gray-600 underline hover:text-gray-900">Карточка студента</Link>}
      />

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_420px]">
        <div className="flex flex-col gap-6">
          <Card title="Состав и сумма" actions={<Badge tone={STATUS_TONE[state.status]}>{ORDER_STATUS_LABEL[state.status]}</Badge>}>
            <p className="text-sm">{sale.packageName && <span className="font-medium">{sale.packageName} · </span>}{contentsText(sale) || "—"}</p>
            <dl className="mt-3 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
              <div><dt className="text-xs text-gray-500">Сумма заказа</dt><dd className="text-lg font-semibold">{fmtMoney(sale.amount)}</dd></div>
              <div><dt className="text-xs text-gray-500">Внесено</dt><dd className="text-lg font-semibold">{fmtMoney(state.paid)}</dd></div>
              <div><dt className="text-xs text-gray-500">Осталось</dt><dd className={`text-lg font-semibold ${state.due > 0 && state.status !== "CANCELLED" ? "text-red-700" : ""}`}>{fmtMoney(state.status === "CANCELLED" ? 0 : state.due)}</dd></div>
              <div><dt className="text-xs text-gray-500">Скидка</dt><dd className="text-lg font-semibold">{sale.discountPct ? `${sale.discountPct}%` : "—"}</dd></div>
            </dl>
            <p className="mt-2 text-xs text-gray-500">
              {sale.manualPrice ? "Цена задана вручную — продажа по старым условиям" : `Цена без скидки ${fmtMoney(sale.listPrice)}`}{sale.discountReason && ` · причина скидки: ${sale.discountReason}`}
              {sale.priceList && ` · прайс от ${fmtDate(sale.priceList.createdAt)}${state.paid > 0 ? " (зафиксирован)" : ""}`}
              {sale.note && ` · ${sale.note}`}
            </p>
            {canBackfill && state.status !== "CANCELLED" && (
              <ActionForm action={setOrderDate} className="mt-3 flex flex-wrap items-center gap-2 text-xs text-gray-500">
                <input type="hidden" name="saleId" value={sale.id} />
                <span>Дата продажи</span>
                <span className="w-44"><DateInput name="day" defaultValue={todayLocal(sale.createdAt)} max={today} required autoSubmit className={dateCls} /></span>
                <span>если продали раньше, чем внесли в систему</span>
              </ActionForm>
            )}
            {state.status === "CANCELLED" && <p className="mt-2 rounded-lg bg-gray-100 px-3 py-2 text-sm text-gray-700">Отменён {fmtDateTime(sale.cancelledAt!)}: {sale.cancelReason}</p>}
            {state.status === "PREPAID" && (
              <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">
                Предоплата: клиент должен доплатить {fmtMoney(state.due)}{sale.theoryFormat === "OFFLINE" ? (group ? ` до начала занятий («${group.name}», ${fmtDate(group.firstLessonAt)})` : " до начала занятий в группе") : ""}.
              </p>
            )}
            {risk && (
              <p className="mt-2 rounded-lg bg-red-50 px-3 py-2 text-sm font-medium text-red-800">
                {risk === "STARTED" ? `Группа «${group!.name}» уже идёт, а долг ${fmtMoney(state.due)} не закрыт.` : `Группа «${group!.name}» начинается ${fmtDate(group!.firstLessonAt)}, а долг ${fmtMoney(state.due)} ещё не закрыт.`} Занятия не блокируются — договоритесь с клиентом об оплате.
              </p>
            )}
            {payable && state.due > 0 && (
              <div className="mt-3 border-t border-gray-100 pt-3">
                <p className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="font-medium text-gray-700">{state.paid > 0 ? "Доплатит до" : "Оплатит до"}:</span>
                  {sale.dueDay ? <span className="font-semibold">{dayText(sale.dueDay)}</span> : <span className="text-gray-500">день не указан</span>}
                  {due.state === "OVERDUE" && <Badge tone="red">просрочено на {due.days} дн.</Badge>}
                  {due.state === "TODAY" && <Badge tone="amber">сегодня</Badge>}
                  {due.state === "AHEAD" && <Badge tone="gray">через {due.days} дн.</Badge>}
                  {sale.dueDay && groupDay && sale.dueDay > groupDay && <Badge tone="red">позже начала группы</Badge>}
                  {sale.dueMoves > 0 && <span className="text-xs text-gray-500">переносили: {sale.dueMoves} раз(а)</span>}
                </p>
                <ActionForm action={moveDueDay} className="mt-2 flex flex-wrap items-end gap-2" resetOnSuccess>
                  <input type="hidden" name="saleId" value={sale.id} />
                  <div className="flex w-48 flex-col gap-1 text-sm"><span className="text-xs text-gray-500">{sale.dueDay ? "Перенести на" : "Когда клиент заплатит"}</span>
                    <DateInput key={sale.dueDay ?? "none"} name="dueDay" min={today} max={capDay ?? undefined} workDays={workDays} required placeholder="выберите день" />
                  </div>
                  {sale.dueDay && (
                    <label className="flex min-w-44 flex-1 flex-col gap-1 text-sm"><span className="text-xs text-gray-500">Почему переносится</span>
                      <input name="reason" required maxLength={200} placeholder="например: зарплата 5-го" className={inputCls} />
                    </label>
                  )}
                  <SubmitButton variant="secondary">{sale.dueDay ? "Перенести" : "Сохранить"}</SubmitButton>
                </ActionForm>
                <p className="mt-1.5 text-xs text-gray-500">
                  Только рабочие дни филиала{capDay ? `, не позже начала группы (${dayText(capDay)})` : sale.theoryFormat === "OFFLINE" && !group ? ". Группа ещё не выбрана — когда студент попадёт в группу, день должен быть не позже её начала" : ""}.
                </p>
              </div>
            )}
          </Card>

          <Card title="Оплаты">
            {sale.payments.length === 0 ? <p className="text-sm text-gray-400">Оплат пока нет</p> : (
              <ul className="divide-y divide-gray-100 text-sm">
                {sale.payments.map((p) => (
                  <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 py-2">
                    <div className={p.cancelledAt ? "text-gray-400 line-through" : ""}>
                      <span className="font-medium">{p.amount < 0 ? `−${fmtMoney(-p.amount)} возврат` : fmtMoney(p.amount)}</span>
                      <span className="text-gray-500"> · {METHOD[p.method]} · {fmtDateTime(p.createdAt)} · {p.author?.name ?? "—"}{p.note && ` · ${p.note}`}</span>
                    </div>
                    {p.cancelledAt ? <Badge>отменён</Badge> : state.status !== "CANCELLED" && p.amount > 0 && (
                      <div className="flex items-center gap-2">
                        {canBackfill && (
                          <ActionForm action={setOrderDate} className="w-40">
                            <input type="hidden" name="paymentId" value={p.id} />
                            <DateInput name="day" defaultValue={todayLocal(p.createdAt)} max={today} required autoSubmit className={dateCls} title="Когда оплатили на самом деле" />
                          </ActionForm>
                        )}
                        {viewer.role === "ADMIN" && <ActionForm action={undoPayment}><input type="hidden" name="id" value={p.id} /><ConfirmButton>Ошибочный</ConfirmButton></ActionForm>}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {payable && (
              <ActionForm action={addPayment} className="mt-4 flex flex-wrap items-end gap-2 border-t border-gray-100 pt-4" resetOnSuccess>
                <input type="hidden" name="saleId" value={sale.id} />
                <PayFields key={`${state.due}:${sale.dueDay}`} due={state.due} dueDay={sale.dueDay} today={today} workDays={workDays} capDay={capDay} />
                <label className="flex min-w-44 flex-1 flex-col gap-1 text-sm"><span className="font-medium text-gray-700">Способ</span>
                  <Select name="payMethod" defaultValue="KASPI" options={PAY_METHODS.map(([value, label]) => ({ value, label }))} />
                </label>
                <label className="flex min-w-40 flex-1 flex-col gap-1 text-sm"><span className="font-medium text-gray-700">Комментарий</span>
                  <input name="payNote" className={inputCls} />
                </label>
                {canBackfill && (
                  <div className="flex w-44 flex-col gap-1 text-sm"><span className="font-medium text-gray-700">Когда оплатили</span>
                    <DateInput name="paidOn" defaultValue={today} max={today} required />
                  </div>
                )}
                <SubmitButton>Принять оплату</SubmitButton>
              </ActionForm>
            )}
          </Card>

          {editable && branches.length > 0 && (!sale.manualPrice || canBackfill) && (
            <Card title="Изменить состав">
              <ActionForm action={updateOrder}>
                <input type="hidden" name="id" value={sale.id} />
                <OrderFields
                  branches={branches} branchId={sale.branchId} lockBranch paid={state.paid} canManual={canBackfill}
                  initial={{
                    packageId: sale.packageId, theory: sale.theoryFormat !== "NONE", autodromHours: sale.drivingClasses, cityHours: sale.cityHours, ownCarHours: sale.ownCarHours,
                    pdd: sale.pddSubscription, med073: sale.spravka, discountPct: sale.discountPct, discountReason: sale.discountReason ?? "",
                    transmission: sale.transmission ?? "", instructorPref: sale.instructorPref, note: sale.note ?? "",
                    manualPrice: sale.manualPrice, manualAmount: sale.amount, packageName: sale.packageName ?? "",
                  }}
                />
                <div><SubmitButton variant="secondary">Сохранить состав</SubmitButton></div>
              </ActionForm>
            </Card>
          )}
        </div>

        <div className="flex flex-col gap-6">
          {cert.status !== "NONE" && (
            <Card title="Сертификат автошколы" actions={<Badge tone={cert.status === "RECEIVED" ? "green" : cert.status === "TO_LAUNCH" || cert.status === "READY" ? "red" : "amber"}>{CERT_LABEL[cert.status]}</Badge>}>
              <p className="text-sm text-gray-600">
                {cert.status === "WAIT_PAYMENT" && "Запускается на avtomektep.kz только после полной оплаты."}
                {cert.status === "TO_LAUNCH" && (sale.theoryFormat === "OFFLINE" ? `Оплачено полностью. Запустите до начала группы${group ? ` (${fmtDate(group.firstLessonAt)})` : ""}.` : "Оплачено полностью — запустите сейчас.")}
                {cert.status === "IN_PROGRESS" && `Запущен ${fmtDate(sale.certLaunchedAt!)}. Будет готов ${fmtDate(cert.readyAt!)} — через ${cert.daysLeft} дн.`}
                {cert.status === "READY" && `Запущен ${fmtDate(sale.certLaunchedAt!)}, срок вышел ${fmtDate(cert.readyAt!)}. Скачайте сертификат на avtomektep.kz.`}
                {cert.status === "RECEIVED" && `Получен ${fmtDate(sale.certReceivedAt!)} (запущен ${fmtDate(sale.certLaunchedAt!)}).`}
              </p>
              {(cert.status === "TO_LAUNCH" || cert.status === "IN_PROGRESS" || cert.status === "READY") && (
                <ActionForm action={markOrder} className="mt-3">
                  <input type="hidden" name="id" value={sale.id} />
                  <input type="hidden" name="what" value={cert.status === "TO_LAUNCH" ? "certLaunch" : "certReceive"} />
                  <div><SubmitButton variant={cert.status === "IN_PROGRESS" ? "secondary" : "primary"}>{cert.status === "TO_LAUNCH" ? "Запустил на avtomektep.kz" : "Сертификат получен"}</SubmitButton></div>
                </ActionForm>
              )}
            </Card>
          )}

          {(sale.spravka || sale.pddSubscription) && state.status !== "CANCELLED" && (
            <Card title="Выдача">
              <div className="flex flex-col gap-3 text-sm">
                {([["spravka", "Справка 073у", sale.spravka, sale.spravkaIssuedAt, "выдана", "Отметить выданной"], ["pdd", "Доступ к тестам ПДД", sale.pddSubscription, sale.pddOpenedAt, "открыт", "Отметить открытым"]] as const).filter((x) => x[2]).map(([what, label, , at, done, action]) => (
                  <div key={what} className="flex flex-wrap items-center justify-between gap-2">
                    <span>{label}: {at ? <span className="font-medium text-emerald-700">{done} {fmtDate(at)}</span> : <span className="font-medium text-amber-700">ещё нет</span>}</span>
                    <ActionForm action={markOrder}>
                      <input type="hidden" name="id" value={sale.id} /><input type="hidden" name="what" value={what} />
                      <SubmitButton variant="secondary" size="sm">{at ? "Снять отметку" : action}</SubmitButton>
                    </ActionForm>
                  </div>
                ))}
              </div>
            </Card>
          )}

          {seatable && (
            <Card title="Группа" actions={<Badge tone="amber">ищет группу</Badge>}>
              {state.paid <= 0 ? (
                <p className="text-sm text-gray-600">Место в группе занимается после предоплаты. Примите оплату — и здесь появится выбор группы.</p>
              ) : offers.length === 0 ? (
                <p className="text-sm text-gray-600">В филиале нет группы со свободными местами. {sale.lead ? <>Запишите, когда клиенту удобно, <Link href={`/dashboard/leads?lead=${sale.lead.id}`} className="font-medium underline">в сделке, в блоке «Группа»</Link> — он попадёт в набор.</> : "Создайте группу в разделе «Группы»."}</p>
              ) : (
                <ActionForm action={seatFromOrder} className="flex flex-col gap-3">
                  <input type="hidden" name="saleId" value={sale.id} />
                  <Field label="Записать в группу" hint={wish ? "Сверху — группы, которые подходят под записанные пожелания клиента" : "Чтобы видеть, какие группы подходят, запишите пожелания в сделке, в блоке «Группа»"}>
                    <Select name="groupId" required defaultValue="" options={[{ value: "", label: "— выберите группу —" }, ...offers.map((g) => ({ value: g.id, label: `${g.suits ? "✓ " : ""}${g.name} · ${offerText(g)} · ${offerWhen(g)}` }))]} />
                  </Field>
                  <div><SubmitButton>Записать</SubmitButton></div>
                </ActionForm>
              )}
              {sale.lead && offers.length > 0 && state.paid > 0 && <p className="mt-3 text-xs text-gray-500">Не подходит ни одна? Запишите, когда клиенту удобно, <Link href={`/dashboard/leads?lead=${sale.lead.id}`} className="underline">в сделке</Link> — он попадёт в набор новой группы.</p>}
            </Card>
          )}
          {sale.theoryFormat === "OFFLINE" && group && state.status !== "CANCELLED" && (
            <Card title="Группа">
              <p className="text-sm">{canSee(viewer, "groups") ? <Link href={`/dashboard/groups/${group.id}`} className="font-medium text-gray-900 hover:underline">{group.name}</Link> : <span className="font-medium text-gray-900">{group.name}</span>} <span className="text-gray-600">· {group.firstLessonAt > new Date() ? `старт ${fmtDate(group.firstLessonAt)}` : "идёт"}</span></p>
            </Card>
          )}

          {viewer.role === "ADMIN" && (
            <Card title="Кто продал и кто ведёт">
              <ActionForm action={setOrderPeople} className="flex flex-col gap-3">
                <input type="hidden" name="saleId" value={sale.id} />
                <Field label="Кто продал" hint="Получает процент со всех оплат этого заказа, и он идёт в его план — также за недели, которые уже выплачены. «Без менеджера»: процент никому.">
                  <Select name="managerId" defaultValue={sale.managerId ?? NO_SELLER} options={[{ value: NO_SELLER, label: NO_SELLER_LABEL }, ...sellers]} />
                </Field>
                {sale.lead ? (
                  <Field label="Кто ведёт сделку" hint="Получает задачи по сделке и напоминание о доплате; открытые задачи переходят к нему.">
                    <Select name="responsibleId" defaultValue={sale.lead.responsibleId ?? ""} options={[...(sale.lead.responsibleId ? [] : [{ value: "", label: "— не назначен —" }]), ...staff.map(person)]} />
                  </Field>
                ) : (
                  <p className="text-xs text-gray-500">У заказа нет сделки (клиент без телефона), поэтому вести её некому.</p>
                )}
                <div><SubmitButton>Сохранить</SubmitButton></div>
              </ActionForm>
            </Card>
          )}

          {canCancel && (
            <Card title="Отмена заказа">
              <p className="mb-3 text-sm text-gray-500">Клиент отказался. Заказ перестаёт считаться, место в группе освобождается, сделка закрывается как нереализованная.</p>
              <ActionForm action={cancelSale}>
                <input type="hidden" name="id" value={sale.id} />
                <Field label="Вернуть клиенту, ₸" hint={`внесено ${fmtMoney(Math.max(0, state.paid))}; 0 — без возврата`}>
                  <input name="refund" type="number" min={0} max={Math.max(0, state.paid)} defaultValue={0} className={inputCls} />
                </Field>
                <Field label="Причина"><input name="reason" required className={inputCls} placeholder="Не дождался начала группы" /></Field>
                <div><ConfirmButton>Отменить заказ</ConfirmButton></div>
              </ActionForm>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
