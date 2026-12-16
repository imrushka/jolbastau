import { WEEKDAY_SHORT } from "@/lib/lms/time";
import { TimeInput } from "../_ui/controls";
import { SelectField } from "../_ui/pickers";
import { Field, inputCls } from "../_ui/ui";

export function BranchFields({ b, admin = false, staff = [] }: { b?: { name: string; address: string; opensAt: string; closesAt: string; workDays: number[]; online: boolean; maxDiscountPct: number; certDays: number; keeperId: string | null }; admin?: boolean; /** Who can look after the branch's deals; the administrator picks one. */ staff?: { id: string; name: string }[] }) {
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
        <fieldset>
          <legend className="mb-1.5 text-sm font-medium text-gray-700">Что это за филиал</legend>
          <div className="flex flex-col gap-2">
            {([
              ["school", "Автошкола", "Курсы с очной теорией: аудитории, группы, расписание и свой прайс."],
              ["online", "Онлайн", "Теория проходит онлайн: продажи и свой прайс, но нет аудиторий, групп и расписания."],
              ["autodrom", "Автодром", "Только вождение, без теории: продажи и свой прайс на часы и пакеты вождения. Занятия остаются в общем расписании."],
            ] as const).map(([value, title, text], i) => (
              <label key={value} className="flex items-start gap-2 text-sm">
                <input type="radio" name="kind" value={value} defaultChecked={i === 0} className="mt-0.5 h-4 w-4 accent-gray-900" />
                <span><span className="font-medium">{title}</span><span className="block text-gray-500">{text}</span></span>
              </label>
            ))}
          </div>
          <p className="mt-1.5 text-xs text-gray-500">Потом это не меняется.</p>
        </fieldset>
      )}
      {admin && (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Максимальная скидка менеджера, %" hint="больше этого в заказ не ввести">
            <input type="number" name="maxDiscountPct" min={0} max={100} defaultValue={b?.maxDiscountPct ?? 20} required className={inputCls} />
          </Field>
          <Field label="Срок сертификата, дней" hint="от запуска на avtomektep.kz до готовности">
            <input type="number" name="certDays" min={1} defaultValue={b?.certDays ?? 75} required className={inputCls} />
          </Field>
          <div className="sm:col-span-2">
            <SelectField
              label="Кто ведёт сделки без менеджера" name="keeperId" required={false} options={staff} value={b?.keeperId}
              placeholder="— менеджер филиала, иначе тот, кто оформил заказ —"
              hint="Клиент пришёл сам, и продажу никто из менеджеров не вёл: этот человек получает сделку, задачи по ней и напоминание о доплате. Процент за такую продажу не начисляется."
            />
          </div>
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
