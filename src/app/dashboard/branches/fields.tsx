import { WEEKDAY_SHORT } from "@/lib/lms/time";
import { Field, inputCls } from "../_ui/ui";

export function BranchFields({ b }: { b?: { name: string; address: string; opensAt: string; closesAt: string; workDays: number[] } }) {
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
          <input type="time" name="opensAt" defaultValue={b?.opensAt ?? "09:00"} required className={inputCls} />
        </Field>
        <Field label="Закрывается">
          <input type="time" name="closesAt" defaultValue={b?.closesAt ?? "21:00"} required className={inputCls} />
        </Field>
      </div>
      <WeekdayPicker name="workDays" label="Рабочие дни" selected={days} />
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
