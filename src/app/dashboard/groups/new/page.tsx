import { prisma } from "@/lib/prisma";
import { branchFilter, requireSection } from "@/lib/lms/access";
import { addDays, todayLocal } from "@/lib/lms/time";
import { createGroup } from "../../_actions/groups";
import { ActionForm, SubmitButton } from "../../_ui/form";
import { RoomField, SelectField } from "../../_ui/pickers";
import { Card, Field, inputCls, PageHeader } from "../../_ui/ui";
import { WeekdayPicker } from "../../branches/fields";

export default async function NewGroupPage() {
  const viewer = await requireSection("groups");
  const scope = branchFilter(viewer);
  const [branches, rooms, teachers] = await Promise.all([
    prisma.branch.findMany({ where: { online: false, ...(scope.branchId ? { id: scope.branchId } : {}) }, orderBy: { name: "asc" } }),
    prisma.room.findMany({ where: scope, include: { branch: true }, orderBy: { name: "asc" } }),
    prisma.teacher.findMany({ where: { active: true, canTheory: true }, orderBy: { name: "asc" } }),
  ]);

  return (
    <>
      <PageHeader title="Новая группа" subtitle="Занятия группы создаются автоматически по расписанию" />
      <Card className="max-w-3xl">
        <ActionForm action={createGroup}>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Название группы">
              <input name="name" required className={inputCls} placeholder="Теория · Декабрь · вечер" />
            </Field>
            {viewer.role === "ADMIN" && <SelectField label="Филиал" name="branchId" options={branches} />}
            <SelectField
              label="Преподаватель"
              name="teacherId"
              options={teachers}
              required={false}
              placeholder="— назначить позже —"
              hint="Можно назначить позже, но до старта. За 7 дней до начала появится предупреждение."
            />
            <RoomField rooms={rooms} />
          </div>

          <div className="rounded-xl border border-gray-200 bg-gray-50/60 p-4">
            <p className="mb-3 text-sm font-semibold text-gray-800">Расписание</p>
            <div className="grid gap-4 sm:grid-cols-4">
              <Field label="Первое занятие">
                <input type="date" name="firstDate" required defaultValue={addDays(todayLocal(), 1)} className={inputCls} />
              </Field>
              <Field label="Начало">
                <input type="time" name="startTime" required defaultValue="19:00" step={1800} className={inputCls} />
              </Field>
              <Field label="Конец">
                <input type="time" name="endTime" required defaultValue="20:30" step={1800} className={inputCls} />
              </Field>
              <Field label="Всего занятий">
                <input type="number" name="lessonCount" min={1} max={200} required defaultValue={20} className={inputCls} />
              </Field>
            </div>
            <div className="mt-4">
              <WeekdayPicker name="weekdays" label="Дни занятий" selected={[1, 3, 5]} />
            </div>
            <p className="mt-3 text-xs text-gray-500">
              Первое занятие — в выбранную дату, дальше — по выбранным дням в то же время, пока не наберётся нужное количество.
              Время — с шагом 30 минут, в часы работы филиала. Занятость аудитории и преподавателя проверяется автоматически.
            </p>
          </div>
          {rooms.length === 0 && <p className="text-sm text-amber-700">Сначала добавьте аудиторию в филиале.</p>}
          <div><SubmitButton>Создать группу и занятия</SubmitButton></div>
        </ActionForm>
      </Card>
    </>
  );
}
