import { MAX_LESSON_MIN } from "@/lib/lms/schedule";
import { fmtHours, SLOT_MIN } from "@/lib/lms/time";
import { DateInput, Select, TimeInput } from "./controls";
import { Field, inputCls } from "./ui";

/** Lesson lengths on the 30-minute grid, up to the longest lesson allowed. */
const LENGTHS = Array.from({ length: MAX_LESSON_MIN / SLOT_MIN }, (_, i) => (i + 1) * SLOT_MIN);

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
      <Select
        name={name}
        defaultValue={value ?? ""}
        required={required}
        options={[{ value: "", label: placeholder ?? "— выберите —" }, ...options.map((o) => ({ value: o.id, label: o.name }))]}
      />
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
  // Listed branch by branch, so one field works across branches.
  const sorted = [...rooms].sort((a, b) => a.branch.name.localeCompare(b.branch.name, "ru"));
  return (
    <Field label={label}>
      <Select
        name="roomId"
        defaultValue={value ?? ""}
        required={required}
        options={[
          { value: "", label: required ? "— выберите —" : "— без аудитории —" },
          ...sorted.map((r) => ({ value: r.id, label: `${r.name} · ${r.capacity} мест`, group: r.branch.name })),
        ]}
      />
    </Field>
  );
}

/** Pick an existing student, or type a name/phone to create a new one on submit. */
export function StudentPicker({ students, value }: { students: Opt[]; value?: string | null }) {
  return (
    <div className="flex flex-col gap-3 rounded-xl border border-gray-200 bg-gray-50/60 p-4">
      <Field label="Студент">
        <Select name="studentId" defaultValue={value ?? ""} options={[{ value: "", label: "— новый студент —" }, ...students.map((s) => ({ value: s.id, label: s.name }))]} />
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
        <DateInput name="date" defaultValue={date} required />
      </Field>
      <Field label="Начало">
        <TimeInput name="time" defaultValue={time} required />
      </Field>
      {showDuration && (
        <Field label="Длительность">
          <Select name="durationMin" defaultValue={String(duration ?? 60)} search={false} required options={[...new Set([...LENGTHS, duration ?? 60])].sort((a, b) => a - b).map((m) => ({ value: String(m), label: fmtHours(m) }))} />
        </Field>
      )}
    </div>
  );
}
