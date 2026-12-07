import { prisma } from "@/lib/prisma";
import { requireSection } from "@/lib/lms/access";
import { createSale } from "../../_actions/students";
import { ActionForm, SubmitButton } from "../../_ui/form";
import { SelectField, StudentPicker } from "../../_ui/pickers";
import { Card, Field, inputCls, PageHeader } from "../../_ui/ui";

export default async function NewSalePage({ searchParams }: PageProps<"/dashboard/sales/new">) {
  const viewer = await requireSection("sales");
  const sp = await searchParams;
  const studentId = typeof sp.student === "string" ? sp.student : null;

  const [students, branches, managers] = await Promise.all([
    prisma.student.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
    prisma.branch.findMany({ orderBy: { name: "asc" } }),
    viewer.role === "ADMIN"
      ? prisma.user.findMany({ where: { role: { in: ["SALES", "ADMIN", "BRANCH_MANAGER"] } }, select: { id: true, name: true, email: true }, orderBy: { name: "asc" } })
      : Promise.resolve([]),
  ]);

  return (
    <>
      <PageHeader title="Новая продажа" subtitle="Занятия из продажи сразу появляются на балансе студента" />
      <Card className="max-w-2xl">
        <ActionForm action={createSale}>
          <StudentPicker students={students} value={studentId} />

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Занятий теории">
              <input name="theoryClasses" type="number" min={0} defaultValue={0} className={inputCls} />
            </Field>
            <Field label="Занятий вождения">
              <input name="drivingClasses" type="number" min={0} defaultValue={0} className={inputCls} />
            </Field>
          </div>
          <div className="flex flex-wrap gap-5 text-sm">
            <label className="flex items-center gap-2">
              <input type="checkbox" name="spravka" className="h-4 w-4 accent-gray-900" /> Справка 073У
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" name="pddSubscription" className="h-4 w-4 accent-gray-900" /> Подписка на тесты ПДД
            </label>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Сумма, ₸">
              <input name="amount" type="number" min={0} step={100} required className={inputCls} />
            </Field>
            {viewer.role !== "BRANCH_MANAGER" && (
              <SelectField label="Филиал" name="branchId" options={branches} required={false} placeholder="— не указан —" />
            )}
            {viewer.role === "ADMIN" && (
              <SelectField
                label="Менеджер"
                name="managerId"
                options={managers.map((m) => ({ id: m.id, name: m.name ?? m.email ?? m.id }))}
                value={viewer.id}
              />
            )}
          </div>
          <Field label="Комментарий"><input name="note" className={inputCls} /></Field>
          <div><SubmitButton>Оформить продажу</SubmitButton></div>
        </ActionForm>
      </Card>
    </>
  );
}
