import { Field, inputCls } from "../_ui/ui";

export function StudentFields({ s }: { s?: { name: string; phone: string | null; iin: string | null; notes: string | null } }) {
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="ФИО">
          <input name="name" defaultValue={s?.name} required className={inputCls} />
        </Field>
        <Field label="Телефон">
          <input name="phone" defaultValue={s?.phone ?? ""} className={inputCls} placeholder="+7 700 000 00 00" />
        </Field>
        <Field label="ИИН">
          <input name="iin" defaultValue={s?.iin ?? ""} className={inputCls} inputMode="numeric" maxLength={12} />
        </Field>
      </div>
      <Field label="Заметки">
        <textarea name="notes" defaultValue={s?.notes ?? ""} rows={2} className={inputCls} />
      </Field>
    </>
  );
}
