import { Field, inputCls } from "../_ui/ui";

export function TeacherFields({
  t,
  email,
}: {
  t?: { name: string; phone: string | null; hourlyRate: number; canTheory: boolean; canDriving: boolean; active: boolean };
  email?: string | null;
}) {
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Имя">
          <input name="name" defaultValue={t?.name} required className={inputCls} />
        </Field>
        <Field label="Телефон">
          <input name="phone" defaultValue={t?.phone ?? ""} className={inputCls} placeholder="+7 700 000 00 00" />
        </Field>
        <Field label="Ставка в час, ₸">
          <input name="hourlyRate" type="number" min={0} step={100} defaultValue={t?.hourlyRate ?? 0} required className={inputCls} />
        </Field>
      </div>
      <div className="flex flex-wrap gap-5 text-sm">
        <label className="flex items-center gap-2">
          <input type="checkbox" name="canTheory" defaultChecked={t?.canTheory ?? true} className="h-4 w-4 accent-gray-900" /> Ведёт теорию
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" name="canDriving" defaultChecked={t?.canDriving ?? true} className="h-4 w-4 accent-gray-900" /> Ведёт вождение
        </label>
        {t && (
          <label className="flex items-center gap-2">
            <input type="checkbox" name="active" defaultChecked={t.active} className="h-4 w-4 accent-gray-900" /> Работает
          </label>
        )}
      </div>
      <div className="rounded-xl border border-dashed border-gray-300 p-4">
        <p className="mb-3 text-sm font-medium text-gray-700">Вход в систему (необязательно)</p>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Email">
            <input name="email" type="email" defaultValue={email ?? ""} className={inputCls} />
          </Field>
          <Field label={email ? "Новый пароль" : "Пароль"} hint={email ? "Оставьте пустым, чтобы не менять" : "Минимум 8 символов"}>
            <input name="password" type="password" autoComplete="new-password" className={inputCls} />
          </Field>
        </div>
      </div>
    </>
  );
}
