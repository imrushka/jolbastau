import { Field, inputCls } from "./ui";

type Opt = { id: string; name: string };

export function SelectField({ label, name, options, value, placeholder, required = true, hint }: {
  label: string;
  name: string;
  options: Opt[];
  value?: string | null;
  placeholder?: string;
  required?: boolean;
  hint?: string;
}) {
  return (
    <Field label={label} hint={hint}>
      <select name={name} defaultValue={value ?? ""} required={required} className={inputCls}>
        <option value="">{placeholder ?? "— выберите —"}</option>
        {options.map((o) => (
          <option key={o.id} value={o.id}>{o.name}</option>
        ))}
      </select>
    </Field>
  );
}

/** Rooms grouped by branch so one select works across branches. */
export function RoomField({ rooms, value, required = true, label = "Аудитория" }: {
  rooms: { id: string; name: string; capacity: number; branch: { id: string; name: string } }[];
  value?: string | null;
  required?: boolean;
  label?: string;
}) {
  const byBranch = new Map<string, { name: string; rooms: typeof rooms }>();
  for (const r of rooms) {
    const g = byBranch.get(r.branch.id) ?? { name: r.branch.name, rooms: [] };
    g.rooms.push(r);
    byBranch.set(r.branch.id, g);
  }
  return (
    <Field label={label}>
      <select name="roomId" defaultValue={value ?? ""} required={required} className={inputCls}>
        <option value="">{required ? "— выберите —" : "— без аудитории —"}</option>
        {[...byBranch.entries()].map(([id, g]) => (
          <optgroup key={id} label={g.name}>
            {g.rooms.map((r) => (
              <option key={r.id} value={r.id}>{r.name} · {r.capacity} мест</option>
            ))}
          </optgroup>
        ))}
      </select>
    </Field>
  );
}

/** Pick an existing student, or type a name/phone to create a new one on submit. */
export function StudentPicker({ students, value }: { students: Opt[]; value?: string | null }) {
  return (
    <div className="flex flex-col gap-3 rounded-xl border border-gray-200 bg-gray-50/60 p-4">
      <Field label="Студент">
        <select name="studentId" defaultValue={value ?? ""} className={inputCls}>
          <option value="">— новый студент —</option>
          {students.map((s) => (
            <option key={s.id} value={s.id}>{s.name}</option>
          ))}
        </select>
      </Field>
      {!value && (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Имя нового студента">
            <input name="newName" className={inputCls} placeholder="Если студента нет в списке" />
          </Field>
          <Field label="Телефон">
            <input name="newPhone" className={inputCls} placeholder="+7 700 000 00 00" />
          </Field>
        </div>
      )}
    </div>
  );
}

export function DateTimeFields({ date, time, duration, showDuration = true }: { date?: string; time?: string; duration?: number; showDuration?: boolean }) {
  return (
    <div className={`grid gap-4 ${showDuration ? "sm:grid-cols-3" : "sm:grid-cols-2"}`}>
      <Field label="Дата">
        <input type="date" name="date" defaultValue={date} required className={inputCls} />
      </Field>
      <Field label="Начало">
        <input type="time" name="time" defaultValue={time} required step={1800} className={inputCls} />
      </Field>
      {showDuration && (
        <Field label="Длительность, мин">
          <input type="number" name="durationMin" min={30} step={30} defaultValue={duration ?? 60} required className={inputCls} />
        </Field>
      )}
    </div>
  );
}
