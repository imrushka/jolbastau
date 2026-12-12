"use client";

import { useState } from "react";
import type { PriceData, PricePackage } from "@/lib/lms/pricing";
import { Field, inputCls } from "../_ui/ui";

const ITEMS = [
  ["theory", "Теория отдельно, ₸"], ["pdd", "Тесты ПДД, ₸"], ["med073", "Справка 073у, ₸"],
  ["autodromHour", "Час автодрома с инструктором, ₸"], ["cityHour", "Час по городу, ₸"], ["ownCarHour", "Час на своей машине, ₸"],
] as const;

/** Edits a copy of the current prices; saving it makes a new version. */
export function PriceEditor({ initial, online, maxDiscountPct }: { initial: PriceData; online: boolean; maxDiscountPct: number }) {
  const [d, setD] = useState<PriceData>(initial);
  const n = (v: string) => Math.max(0, Math.floor(Number(v) || 0));
  const setPack = (i: number, patch: Partial<PricePackage>) => setD((v) => ({ ...v, packages: v.packages.map((p, j) => (j === i ? { ...p, ...patch } : p)) }));
  const small = `${inputCls} !py-1.5`;

  return (
    <>
      <input type="hidden" name="data" value={JSON.stringify(d)} />
      <div className="grid gap-3 sm:grid-cols-3">
        {ITEMS.map(([key, label]) => (
          <Field key={key} label={label}><input type="number" min={0} value={d[key]} onChange={(e) => setD({ ...d, [key]: n(e.target.value) })} className={inputCls} /></Field>
        ))}
        {!online && (
          <Field label="Занятий в курсе теории" hint="столько занятий получает студент"><input type="number" min={0} value={d.theoryLessons} onChange={(e) => setD({ ...d, theoryLessons: n(e.target.value) })} className={inputCls} /></Field>
        )}
        <Field label="Скидка «сегодня», %" hint={`в день пробного; не больше ${maxDiscountPct}%`}><input type="number" min={0} max={maxDiscountPct} value={d.todayDiscountPct} onChange={(e) => setD({ ...d, todayDiscountPct: n(e.target.value) })} className={inputCls} /></Field>
      </div>

      <div>
        <p className="mb-1.5 text-sm font-medium text-gray-700">Пакеты</p>
        <div className="flex flex-col gap-2">
          {d.packages.map((p, i) => (
            <div key={p.id} className="flex flex-wrap items-center gap-2 rounded-xl border border-gray-200 p-2.5 text-sm">
              <input value={p.name} onChange={(e) => setPack(i, { name: e.target.value })} placeholder="Название" aria-label="Название пакета" className={`${small} min-w-40 flex-1`} />
              <label className="flex items-center gap-1 text-xs text-gray-500">цена<input type="number" min={0} value={p.price} onChange={(e) => setPack(i, { price: n(e.target.value) })} className={`${small} w-28`} /></label>
              <label className="flex items-center gap-1 text-xs text-gray-500">автодром, ч<input type="number" min={0} value={p.autodromHours} onChange={(e) => setPack(i, { autodromHours: n(e.target.value) })} className={`${small} w-16`} /></label>
              {([["theory", "теория"], ["pdd", "ПДД"], ["med073", "073у"]] as const).map(([key, label]) => (
                <label key={key} className="flex items-center gap-1 text-xs"><input type="checkbox" checked={p[key]} onChange={(e) => setPack(i, { [key]: e.target.checked })} className="h-4 w-4 accent-gray-900" />{label}</label>
              ))}
              <button type="button" onClick={() => setD({ ...d, packages: d.packages.filter((_, j) => j !== i) })} className="ml-auto rounded-md px-2 py-1 text-xs text-red-700 hover:bg-red-50">Убрать</button>
            </div>
          ))}
        </div>
        <button
          type="button"
          onClick={() => setD({ ...d, packages: [...d.packages, { id: `p${Date.now().toString(36)}`, name: "", price: 0, theory: false, autodromHours: 0, pdd: false, med073: false }] })}
          className="mt-2 rounded-lg border border-gray-300 px-3 py-1.5 text-sm font-medium hover:border-gray-900"
        >
          + Пакет
        </button>
      </div>
      <Field label="Что изменилось" hint="для истории, необязательно"><input name="note" className={inputCls} placeholder="Подняли цену Комфорта" /></Field>
    </>
  );
}
