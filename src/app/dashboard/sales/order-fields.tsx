"use client";

import { useState } from "react";
import { branchRule, MIN_PAYMENT, PAY_METHODS, priceOrder, type PriceData } from "@/lib/lms/pricing";
import { DateInput, Select } from "../_ui/controls";
import { Field, inputCls, toOptions } from "../_ui/ui";

export interface BranchPrices { id: string; name: string; online: boolean; /** Sells driving only, no theory. */ autodrom: boolean; maxDiscountPct: number; prices: PriceData; since: string; /** ISO weekdays the branch takes payments on. */ workDays: number[] }

export interface OrderInitial {
  packageId: string | null; theory: boolean; autodromHours: number; cityHours: number; ownCarHours: number; pdd: boolean; med073: boolean;
  discountPct: number; discountReason: string; transmission: string; instructorPref: string; note: string;
  /** Priced by hand (a purchase on older prices): the total and the package name are typed in. */
  manualPrice?: boolean; manualAmount?: number; packageName?: string;
}

const EMPTY: OrderInitial = { packageId: null, theory: false, autodromHours: 0, cityHours: 0, ownCarHours: 0, pdd: false, med073: false, discountPct: 0, discountReason: "", transmission: "", instructorPref: "ANY", note: "" };
const money = (n: number) => `${n.toLocaleString("ru-RU")} ₸`;
const TODAY_REASON = "Скидка в день пробного урока";

/**
 * The contents of an order with a live price. `branches` carries each branch's price version:
 * for a new order the current one, for an order with money on it the version it was fixed at.
 */
export function OrderFields({ branches, branchId, lockBranch = false, initial, withPayment = false, paid = 0, canManual = false, today = "" }: {
  branches: BranchPrices[]; branchId?: string | null; lockBranch?: boolean; initial?: OrderInitial; withPayment?: boolean; paid?: number;
  /** The viewer may price an order by hand and date a sale in the past; `today` is the last day the calendar offers. */
  canManual?: boolean; today?: string;
}) {
  const [bid, setBid] = useState(branchId && branches.some((b) => b.id === branchId) ? branchId : branches.length === 1 ? branches[0].id : "");
  const [o, setO] = useState<OrderInitial>(initial ?? EMPTY);
  const [pay, setPay] = useState("");
  const [dueDay, setDueDay] = useState("");
  const [manual, setManual] = useState(!!initial?.manualPrice);
  const [manualAmount, setManualAmount] = useState(initial?.manualPrice && initial.manualAmount ? String(initial.manualAmount) : "");
  const [manualName, setManualName] = useState(initial?.manualPrice ? initial.packageName ?? "" : "");
  const branch = branches.find((b) => b.id === bid) ?? null;
  const set = (patch: Partial<OrderInitial>) => setO((v) => ({ ...v, ...patch }));

  // A hand-priced order has no package of the current price list behind it: every position is ticked freely.
  const pack = manual ? null : branch?.prices.packages.find((p) => p.id === o.packageId) ?? null;
  const price = branch ? priceOrder(branch.prices, { ...o, packageId: pack?.id ?? null }) : null;
  const drives = !!price && price.autodromHours + price.cityHours > 0;
  // Driving without theory belongs to the autodrom branch, a course to a school: say so before the form is sent.
  const autodrom = branches.find((b) => b.autodrom) ?? null;
  const wrong = branch && price ? branchRule(branch, price, !!autodrom) : null;
  const pickBranch = (id: string) => {
    setBid(id);
    set(branches.find((b) => b.id === id)?.autodrom ? { packageId: null, theory: false } : { packageId: null });
  };
  const total = manual ? Math.max(0, Math.floor(Number(manualAmount) || 0)) : price?.total ?? 0;
  const rate = (text: string) => (manual ? undefined : text);
  // Switching to a hand-typed price keeps what the chosen package held, so nothing has to be ticked again.
  const switchManual = (on: boolean) => {
    if (on && pack) {
      set({ packageId: null, theory: o.theory || pack.theory, pdd: o.pdd || pack.pdd, med073: o.med073 || pack.med073, autodromHours: Math.max(o.autodromHours, pack.autodromHours), discountPct: 0, discountReason: "" });
      if (!manualName) setManualName(pack.name);
    }
    setManual(on);
  };
  const hoursInput = (key: "autodromHours" | "cityHours" | "ownCarHours", min = 0) => (
    <input
      name={key} type="number" min={min} max={300} value={Math.max(o[key], min)}
      onChange={(e) => set({ [key]: Math.max(min, Math.floor(Number(e.target.value) || 0)) })} className={inputCls}
    />
  );

  return (
    <>
      {lockBranch ? <input type="hidden" name="branchId" value={bid} /> : (
        <Field label="Филиал" hint={branch ? `Прайс от ${branch.since} · ${branch.autodrom ? "только вождение, без теории" : branch.online ? "онлайн-теория" : "очная теория"}` : "От филиала зависят цены и формат теории"}>
          <Select name="branchId" value={bid} onChange={pickBranch} required options={[{ value: "", label: "— выберите —" }, ...toOptions(branches)]} />
        </Field>
      )}

      {branch && price && (
        <>
          {(canManual || manual) && (
            <label className="flex items-start gap-2.5 rounded-xl border border-gray-200 px-3 py-2.5 text-sm">
              <input type="checkbox" name="manualPrice" checked={manual} onChange={(e) => switchManual(e.target.checked)} className="mt-0.5 h-4 w-4 accent-gray-900" />
              <span>
                <span className="font-medium">Продажа по старым условиям — цену ввожу сам</span>
                <span className="block text-xs text-gray-500">Для покупок, сделанных по прежнему прайсу: отметьте, что входило, и введите сумму, о которой договорились. Текущий прайс и скидки не применяются.</span>
              </span>
            </label>
          )}

          {manual ? (
            <Field label="Название пакета, как было тогда" hint="необязательно — например «Старт (ноябрь)»">
              <input name="manualPackageName" value={manualName} onChange={(e) => setManualName(e.target.value)} maxLength={60} className={inputCls} />
            </Field>
          ) : (
          <fieldset>
            <legend className="mb-1.5 text-sm font-medium text-gray-700">Пакет</legend>
            <input type="hidden" name="packageId" value={pack?.id ?? ""} />
            <div className="grid gap-2 sm:grid-cols-2">
              {[null, ...branch.prices.packages.filter((p) => !(branch.autodrom && p.theory))].map((p) => {
                const on = (p?.id ?? null) === (pack?.id ?? null);
                return (
                  <button
                    key={p?.id ?? "custom"} type="button" onClick={() => set({ packageId: p?.id ?? null })}
                    className={`rounded-xl border px-3 py-2 text-left text-sm transition-colors ${on ? "border-gray-900 bg-gray-900 text-white" : "border-gray-300 bg-white hover:border-gray-900"}`}
                  >
                    <span className="flex items-baseline justify-between gap-2">
                      <span className="font-medium">{p?.name ?? "Свой набор"}</span>
                      {p && <span className="whitespace-nowrap">{money(p.price)}</span>}
                    </span>
                    <span className={`block text-xs ${on ? "text-gray-300" : "text-gray-500"}`}>
                      {p ? [p.theory && "теория", p.autodromHours > 0 && `автодром ${p.autodromHours} ч`, p.pdd && "ПДД", p.med073 && "073у"].filter(Boolean).join(" · ") : "позиции по отдельности"}
                    </span>
                  </button>
                );
              })}
            </div>
          </fieldset>
          )}

          <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
            {([["theory", branch.online ? "Теория онлайн" : "Теория очно", pack?.theory], ["pdd", "Доступ к тестам ПДД", pack?.pdd], ["med073", "Справка 073у", pack?.med073]] as const).filter(([key]) => !(branch.autodrom && key === "theory")).map(([key, label, inPack]) => (
              <label key={key} className={`flex items-center gap-2 ${inPack ? "text-gray-400" : ""}`}>
                <input type="checkbox" name={key} checked={!!inPack || o[key]} disabled={!!inPack} onChange={(e) => set({ [key]: e.target.checked })} className="h-4 w-4 accent-gray-900" />
                {label}{inPack && " (в пакете)"}
              </label>
            ))}
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Автодром с инструктором, ч" hint={rate(pack?.autodromHours ? `в пакете ${pack.autodromHours}, сверх — ${money(branch.prices.autodromHour)}/ч` : `${money(branch.prices.autodromHour)}/ч`)}>
              {hoursInput("autodromHours", pack?.autodromHours ?? 0)}
            </Field>
            <Field label="По городу, ч" hint={rate(`${money(branch.prices.cityHour)}/ч`)}>{hoursInput("cityHours")}</Field>
            <Field label="На своей машине, ч" hint={manual ? "без инструктора" : `без инструктора, ${money(branch.prices.ownCarHour)}/ч`}>{hoursInput("ownCarHours")}</Field>
          </div>
          {wrong && (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl bg-amber-50 px-3 py-2.5 text-sm text-amber-900">
              <span className="min-w-0 flex-1">{wrong}</span>
              {!branch.autodrom && autodrom && !lockBranch && (
                <button type="button" onClick={() => pickBranch(autodrom.id)} className="shrink-0 rounded-lg border border-amber-300 bg-white px-3 py-1 text-sm font-medium text-amber-900 hover:border-amber-500">Перейти в «{autodrom.name}»</button>
              )}
            </div>
          )}
          {drives && (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Коробка">
                <Select name="transmission" value={o.transmission} onChange={(v) => set({ transmission: v })} options={[{ value: "", label: "— не решили —" }, { value: "AUTO", label: "Автомат" }, { value: "MANUAL", label: "Механика" }]} />
              </Field>
              <Field label="Инструктор">
                <Select name="instructorPref" value={o.instructorPref} onChange={(v) => set({ instructorPref: v })} options={[{ value: "ANY", label: "Любой" }, { value: "FEMALE", label: "Женщина" }, { value: "MALE", label: "Мужчина" }]} />
              </Field>
            </div>
          )}

          {manual ? (
            <div className="rounded-xl bg-gray-50 p-4 text-sm">
              <Field label="Сумма заказа, ₸" hint={price.listPrice > 0 ? `по текущему прайсу такой набор стоит ${money(price.listPrice)}` : "сначала отметьте, что купил клиент"}>
                <input name="manualAmount" type="number" min={Math.max(1, paid)} step={1} required value={manualAmount} onChange={(e) => setManualAmount(e.target.value)} placeholder="например, 65000" className={inputCls} />
              </Field>
              {paid > 0 && <p className="mt-2 text-xs text-gray-500">Уже внесено {money(paid)}, останется {money(Math.max(0, total - paid))}.</p>}
            </div>
          ) : (
          <>
          <div className="grid gap-4 sm:grid-cols-[140px_minmax(0,1fr)]">
            <Field label="Скидка, %" hint={`до ${branch.maxDiscountPct}%`}>
              <input name="discountPct" type="number" min={0} max={branch.maxDiscountPct} value={o.discountPct} onChange={(e) => set({ discountPct: Math.max(0, Math.floor(Number(e.target.value) || 0)) })} className={inputCls} />
            </Field>
            <Field label="Причина скидки">
              <div className="flex gap-2">
                <input name="discountReason" value={o.discountReason} onChange={(e) => set({ discountReason: e.target.value })} placeholder={o.discountPct > 0 ? "обязательно" : "—"} className={inputCls} />
                {branch.prices.todayDiscountPct > 0 && (
                  <button type="button" onClick={() => set({ discountPct: branch.prices.todayDiscountPct, discountReason: TODAY_REASON })} className="shrink-0 rounded-lg border border-gray-300 px-3 text-sm font-medium hover:border-gray-900">
                    Сегодня −{branch.prices.todayDiscountPct}%
                  </button>
                )}
              </div>
            </Field>
          </div>

          <div className="rounded-xl bg-gray-50 p-4 text-sm">
            {price.lines.length === 0 && <p className="text-gray-500">Выберите пакет или добавьте позиции.</p>}
            {price.lines.map((l) => (
              <p key={l.label} className="flex justify-between gap-3"><span className="text-gray-600">{l.label}</span><span>{money(l.price)}</span></p>
            ))}
            {price.discount > 0 && <p className="flex justify-between gap-3 text-emerald-700"><span>Скидка {o.discountPct}%</span><span>−{money(price.discount)}</span></p>}
            <p className="mt-2 flex justify-between gap-3 border-t border-gray-200 pt-2 text-base font-semibold"><span>Итого</span><span>{money(price.total)}</span></p>
            {o.discountPct > branch.maxDiscountPct && <p className="mt-1 text-xs text-red-700">Скидка больше предела филиала ({branch.maxDiscountPct}%).</p>}
            {paid > 0 && <p className="mt-1 text-xs text-gray-500">Уже внесено {money(paid)}, останется {money(Math.max(0, price.total - paid))}. Цены зафиксированы на день первой оплаты.</p>}
          </div>
          </>
          )}

          {withPayment && (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Оплата сейчас, ₸" hint={`0 — оформить без оплаты; предоплата от ${money(MIN_PAYMENT)}`}>
                <div className="flex gap-2">
                  <input name="payAmount" type="number" min={0} max={total} step={1} value={pay} onChange={(e) => setPay(e.target.value)} placeholder="0" className={inputCls} />
                  <button type="button" onClick={() => setPay(String(total))} className="shrink-0 rounded-lg border border-gray-300 px-3 text-sm font-medium hover:border-gray-900">Вся сумма</button>
                </div>
              </Field>
              <Field label="Способ оплаты">
                <Select name="payMethod" defaultValue="KASPI" options={PAY_METHODS.map(([value, label]) => ({ value, label }))} />
              </Field>
              {total > 0 && (Number(pay) || 0) < total && (
                <Field
                  label={(Number(pay) || 0) > 0 ? "Доплатит до" : "Оплатит до"}
                  hint={(Number(pay) || 0) > 0 ? `спросите клиента, когда он внесёт остаток ${money(total - (Number(pay) || 0))}; только рабочие дни филиала` : "необязательно, пока денег не взяли; только рабочие дни филиала"}
                >
                  <DateInput name="dueDay" value={dueDay} onChange={setDueDay} min={today || undefined} workDays={branch.workDays} required={(Number(pay) || 0) > 0} placeholder="выберите день" />
                </Field>
              )}
              {canManual && today && (
                <Field label="Дата продажи" hint="сегодня или раньше — на этот день запишутся продажа и выручка">
                  <DateInput name="paidOn" defaultValue={today} max={today} required />
                </Field>
              )}
            </div>
          )}
          <Field label={manual ? "Почему цена своя" : "Комментарий"}>
            <input name="note" value={o.note} onChange={(e) => set({ note: e.target.value })} required={manual} placeholder={manual ? "например: купили 20 ноября по прайсу того времени" : undefined} className={inputCls} />
          </Field>
        </>
      )}
    </>
  );
}
