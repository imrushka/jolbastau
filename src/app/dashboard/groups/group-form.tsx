"use client";

import { useState } from "react";
import { createGroup } from "../_actions/groups";
import { Select } from "../_ui/controls";
import { ActionForm, SubmitButton } from "../_ui/form";
import { Field } from "../_ui/ui";
import { ScheduleBuilder } from "./schedule-builder";

interface Named { id: string; name: string }

/** New group: who, where, and the course schedule (checked against the live timetable as you go). */
export function GroupForm({
  branches,
  rooms,
  teachers,
  fixedBranchId,
  budget,
  from,
  preset,
}: {
  branches: Named[];
  rooms: (Named & { capacity: number; branchId: string })[];
  teachers: Named[];
  /** A branch manager creates groups only in their own branch. */
  fixedBranchId: string | null;
  budget: number;
  from: string;
  /** A group proposed from the waiting pool: branch, language, days and start time are filled in. */
  preset?: { branchId?: string; language?: string; weekdays: number[]; startTime: string; minutes?: number; note?: string };
}) {
  const [branchId, setBranchId] = useState(fixedBranchId ?? (preset?.branchId && branches.some((b) => b.id === preset.branchId) ? preset.branchId : branches.length === 1 ? branches[0].id : ""));
  const [language, setLanguage] = useState(preset?.language === "RU" || preset?.language === "KK" ? preset.language : "");
  const [roomId, setRoomId] = useState("");
  const [teacherId, setTeacherId] = useState("");
  const branchRooms = rooms.filter((r) => r.branchId === branchId);

  return (
    <ActionForm action={createGroup}>
      <div className="grid gap-4 sm:grid-cols-2">
        {preset?.note && <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-900 ring-1 ring-emerald-200 sm:col-span-2">{preset.note}</p>}
        <p className="text-sm text-gray-500 sm:col-span-2">Название группа получит сама: «Группа» и следующий номер по порядку.</p>
        {fixedBranchId ? (
          <input type="hidden" name="branchId" value={fixedBranchId} />
        ) : (
          <Field label="Филиал">
            <Select
              name="branchId"
              required
              value={branchId}
              onChange={(v) => {
                setBranchId(v);
                setRoomId("");
              }}
              options={[{ value: "", label: "— выберите —" }, ...branches.map((b) => ({ value: b.id, label: b.name }))]}
            />
          </Field>
        )}
        <Field label="Язык обучения" hint="По нему клиентам подбирают группу">
          <Select name="language" required value={language} onChange={setLanguage} options={[{ value: "", label: "— выберите —" }, { value: "RU", label: "Русский" }, { value: "KK", label: "Казахский" }]} />
        </Field>
        <Field label="Преподаватель" hint="Можно назначить позже, но до старта. За 7 дней до начала появится предупреждение.">
          <Select name="teacherId" value={teacherId} onChange={setTeacherId} options={[{ value: "", label: "— назначить позже —" }, ...teachers.map((t) => ({ value: t.id, label: t.name }))]} />
        </Field>
        <Field label="Аудитория" hint={branchId ? undefined : "Сначала выберите филиал"}>
          <Select
            name="roomId"
            required
            disabled={!branchId}
            value={roomId}
            onChange={setRoomId}
            options={[{ value: "", label: "— выберите —" }, ...branchRooms.map((r) => ({ value: r.id, label: `${r.name} · ${r.capacity} мест` }))]}
          />
        </Field>
      </div>

      <ScheduleBuilder budget={budget} from={from} preset={preset} context={{ branchId, roomId, teacherId }} />

      {branchId && branchRooms.length === 0 && <p className="text-sm text-amber-700">В этом филиале нет аудиторий — добавьте их на странице филиала.</p>}
      <div><SubmitButton>Создать группу и занятия</SubmitButton></div>
    </ActionForm>
  );
}
