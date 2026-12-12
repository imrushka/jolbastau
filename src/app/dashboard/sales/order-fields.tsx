"use client";

import { useState } from "react";
import { MIN_PAYMENT, PAY_METHODS, priceOrder, type PriceData } from "@/lib/lms/pricing";
import { Field, inputCls } from "../_ui/ui";

export interface BranchPrices { id: string; name: string; online: boolean; maxDiscountPct: number; prices: PriceData; since: string }

export interface OrderInitial {
  packageId: string | null; theory: boolean; autodromHours: number; cityHours: number; ownCarHours: number; pdd: boolean; med073: boolean;
  discountPct: number; discountReason: string; transmission: string; instructorPref: string; note: string;
}

const EMPTY: OrderInitial = { packageId: null, theory: false, autodromHours: 0, cityHours: 0, ownCarHours: 0, pdd: false, med073: false, discountPct: 0, discountReason: "", transmission: "", instructorPref: "ANY", note: "" };
const money = (n: number) => `${n.toLocaleString("ru-RU")} ₸`;
const TODAY_REASON = "Скидка в день пробного урока";

/**
 * The contents of an order with a live price. `branches` carries each branch's price version:
 * for a new order the current one, for an order with money on it the version it was fixed at.
 */
export function OrderFields({ branches, branchId, lockBranch = false, initial, withPayment = false, paid = 0 }: {
  branches: BranchPrices[]; branchId?: string | null; lockBranch?: boolean; initial?: OrderInitial; withPayment?: boolean; paid?: number;
}) {
  const [bid, setBid] = useState(branchId && branches.some((b) => b.id === branchId) ? branchId : branches.length === 1 ? branches[0].id : "");
  const [o, setO] = useState<OrderInitial>(initial ?? EMPTY);
  const [pay, setPay] = useState("");
  const branch = branches.find((b) => b.id === bid) ?? null;
  const set = (patch: Partial<OrderInitial>) => setO((v) => ({ ...v, ...patch }));

  const pack = branch?.prices.packages.find((p) => p.id === o.packageId) ?? null;
  const price = branch ? priceOrder(branch.prices, { ...o, packageId: pack?.id ?? null }) : null;
  const drives = !!price && price.autodromHours + price.cityHours > 0;
  const hoursInput = (key: "autodromHours" | "cityHours" | "ownCarHours", min = 0) => (
    <input
      name={key} type="number" min={min} max={300} value={Math.max(o[key], min)}
      onChange={(e) => set({ [key]: Math.max(min, Math.floor(Number(e.target.value) || 0)) })} className={inputCls}
    />
  );

  return (
    <>
      {lockBranch ? <input type="hidden" name="branchId" value={bid} /> : (
        <Field label="Филиал" hint={branch ? `Прайс от ${branch.since} · ${branch.online ? "онлайн-теория" : "очная теория"}` : "От филиала зависят цены и формат теории"}>
          <select name="branchId" value={bid} onChange={(e) => { setBid(e.target.value); set({ packageId: null }); }} required className={inputCls}>
            <option value="">— выберите —</option>
            {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
        </Field>
      )}

      {branch && price && (
        <>
          <fieldset>
            <legend className="mb-1.5 text-sm font-medium text-gray-700">Пакет</legend>
            <input type="hidden" name="packageId" value={pack?.id ?? ""} />
            <div className="grid gap-2 sm:grid-cols-2">
              {[null, ...branch.prices.packages].map((p) => {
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

          <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
            {([["theory", branch.online ? "Теория онлайн" : "Теория очно", pack?.theory], ["pdd", "Доступ к тестам ПДД", pack?.pdd], ["med073", "Справка 073у", pack?.med073]] as const).map(([key, label, inPack]) => (
              <label key={key} className={`flex items-center gap-2 ${inPack ? "text-gray-400" : ""}`}>
                <input type="checkbox" name={key} checked={!!inPack || o[key]} disabled={!!inPack} onChange={(e) => set({ [key]: e.target.checked })} className="h-4 w-4 accent-gray-900" />
                {label}{inPack && " (в пакете)"}
              </label>
            ))}
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Автодром с инструктором, ч" hint={pack?.autodromHours ? `в пакете ${pack.autodromHours}, сверх — ${money(branch.prices.autodromHour)}/ч` : `${money(branch.prices.autodromHour)}/ч`}>
              {hoursInput("autodromHours", pack?.autodromHours ?? 0)}
            </Field>
            <Field label="По городу, ч" hint={`${money(branch.prices.cityHour)}/ч`}>{hoursInput("cityHours")}</Field>
            <Field label="На своей машине, ч" hint={`без инструктора, ${money(branch.prices.ownCarHour)}/ч`}>{hoursInput("ownCarHours")}</Field>
          </div>
          {drives && (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Коробка">
                <select name="transmission" value={o.transmission} onChange={(e) => set({ transmission: e.target.value })} className={inputCls}>
                  <option value="">— не решили —</option><option value="AUTO">Автомат</option><option value="MANUAL">Механика</option>
                </select>
              </Field>
              <Field label="Инструктор">
                <select name="instructorPref" value={o.instructorPref} onChange={(e) => set({ instructorPref: e.target.value })} className={inputCls}>
                  <option value="ANY">Любой</option><option value="FEMALE">Женщина</option><option value="MALE">Мужчина</option>
                </select>
              </Field>
            </div>
          )}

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

          {withPayment && (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Оплата сейчас, ₸" hint={`0 — оформить без оплаты; предоплата от ${money(MIN_PAYMENT)}`}>
                <div className="flex gap-2">
                  <input name="payAmount" type="number" min={0} max={price.total} step={1} value={pay} onChange={(e) => setPay(e.target.value)} placeholder="0" className={inputCls} />
                  <button type="button" onClick={() => setPay(String(price.total))} className="shrink-0 rounded-lg border border-gray-300 px-3 text-sm font-medium hover:border-gray-900">Вся сумма</button>
                </div>
              </Field>
              <Field label="Способ оплаты">
                <select name="payMethod" defaultValue="KASPI" className={inputCls}>{PAY_METHODS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
              </Field>
            </div>
          )}
          <Field label="Комментарий"><input name="note" value={o.note} onChange={(e) => set({ note: e.target.value })} className={inputCls} /></Field>
        </>
      )}
    </>
  );
}
