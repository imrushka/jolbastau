"use client";

import { useState } from "react";
import { DateInput } from "../../_ui/controls";
import { inputCls } from "../../_ui/ui";

const money = (n: number) => `${n.toLocaleString("ru-RU")} ₸`;

/**
 * The amount of a payment and — when it does not close the debt — the day the client promises the rest.
 * The day is asked every time a part is paid: the manager asks the client, the system only checks the calendar.
 */
export function PayFields({ due, dueDay, today, workDays, capDay }: { due: number; dueDay: string | null; today: string; workDays: number[]; /** Group start: the latest day for an offline course. */ capDay?: string | null }) {
  const [amount, setAmount] = useState(String(due));
  const left = due - Math.max(0, Math.floor(Number(amount) || 0));
  return (
    <>
      <label className="flex w-36 flex-col gap-1 text-sm"><span className="font-medium text-gray-700">Сумма, ₸</span>
        <input name="payAmount" type="number" min={1} max={due} required value={amount} onChange={(e) => setAmount(e.target.value)} className={inputCls} />
      </label>
      {left > 0 && left < due && (
        <div className="flex w-60 flex-col gap-1 text-sm"><span className="whitespace-nowrap font-medium text-gray-700">Остаток {money(left)} — до</span>
          <DateInput name="dueDay" defaultValue={dueDay && dueDay >= today ? dueDay : ""} min={today} max={capDay ?? undefined} workDays={workDays} required placeholder="спросите клиента" />
        </div>
      )}
    </>
  );
}
