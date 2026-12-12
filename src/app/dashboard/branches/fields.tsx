import { WEEKDAY_SHORT } from "@/lib/lms/time";
import { TimeInput } from "../_ui/controls";
import { Field, inputCls } from "../_ui/ui";

export function BranchFields({ b, admin = false }: { b?: { name: string; address: string; opensAt: string; closesAt: string; workDays: number[]; online: boolean; maxDiscountPct: number; certDays: number }; admin?: boolean }) {
  const days = b?.workDays ?? [1, 2, 3, 4, 5, 6];
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Название">
          <input name="name" defaultValue={b?.name} required className={inputCls} placeholder="Филиал на Абая" />
        </Field>
        <Field label="Адрес">
          <input name="address" defaultValue={b?.address} required className={inputCls} placeholder="пр. Абая, 10" />
        </Field>
        <Field label="Открывается">
          <TimeInput name="opensAt" defaultValue={b?.opensAt ?? "09:00"} required from="00:00" />
        </Field>
        <Field label="Закрывается">
          <TimeInput name="closesAt" defaultValue={b?.closesAt ?? "21:00"} required from="00:00" />
        </Field>
      </div>
      <WeekdayPicker name="workDays" label="Рабочие дни" selected={days} />
      {!b && (
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" name="online" className="mt-0.5 h-4 w-4 accent-gray-900" />
          <span><span className="font-medium">Онлайн-филиал</span><span className="block text-gray-500">Теория проходит онлайн: у филиала есть студенты, продажи и свой прайс, но нет аудиторий, групп и расписания. Потом это не меняется.</span></span>
        </label>
      )}
      {admin && (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Максимальная скидка менеджера, %" hint="больше этого в заказ не ввести">
            <input type="number" name="maxDiscountPct" min={0} max={100} defaultValue={b?.maxDiscountPct ?? 20} required className={inputCls} />
          </Field>
          <Field label="Срок сертификата, дней" hint="от запуска на avtomektep.kz до готовности">
            <input type="number" name="certDays" min={1} defaultValue={b?.certDays ?? 75} required className={inputCls} />
          </Field>
        </div>
      )}
    </>
  );
}

export function WeekdayPicker({ name, label, selected }: { name: string; label: string; selected: number[] }) {
  return (
    <fieldset>
      <legend className="mb-1.5 text-sm font-medium text-gray-700">{label}</legend>
      <div className="flex flex-wrap gap-2">
        {WEEKDAY_SHORT.map((d, i) => (
          <label key={d} className="cursor-pointer">
            <input type="checkbox" name={name} value={i + 1} defaultChecked={selected.includes(i + 1)} className="peer sr-only" />
            <span className="inline-flex h-9 w-11 items-center justify-center rounded-lg border border-gray-300 text-sm font-medium text-gray-600 transition-colors peer-checked:border-gray-900 peer-checked:bg-gray-900 peer-checked:text-white peer-focus-visible:ring-2 peer-focus-visible:ring-gray-900/20">
              {d}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
