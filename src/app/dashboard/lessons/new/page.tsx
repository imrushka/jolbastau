import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getBalances } from "@/lib/lms/queries";
import { branchFilter, requireSection } from "@/lib/lms/access";
import { addDays, todayLocal } from "@/lib/lms/time";
import { createDrivingLesson } from "../../_actions/lessons";
import { ActionForm, SubmitButton } from "../../_ui/form";
import { DateTimeFields, SelectField } from "../../_ui/pickers";
import { Card, Field, inputCls, PageHeader } from "../../_ui/ui";

export default async function NewDrivingLessonPage() {
  const viewer = await requireSection("schedule");
  if (viewer.role !== "ADMIN" && viewer.role !== "BRANCH_MANAGER") redirect("/dashboard/schedule");
  const scope = branchFilter(viewer);

  const [students, teachers, branches] = await Promise.all([
    prisma.student.findMany({ where: { sales: { some: { drivingClasses: { gt: 0 } } } }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    prisma.teacher.findMany({ where: { active: true, canDriving: true }, orderBy: { name: "asc" } }),
    prisma.branch.findMany({ where: { online: false, autodrom: false, ...(scope.branchId ? { id: scope.branchId } : {}) }, orderBy: { name: "asc" } }),
  ]);
  const balances = await getBalances(students.map((s) => s.id));
  const options = students
    .map((s) => ({ ...s, left: balances.get(s.id)!.driving.available }))
    .filter((s) => s.left > 0)
    .map((s) => ({ id: s.id, name: `${s.name} · свободно ${s.left / 60} ч` }));

  return (
    <>
      <PageHeader title="Занятие по вождению" subtitle="Один инструктор и один студент. Списывает одно оплаченное занятие вождения." />
      <Card className="max-w-2xl">
        <ActionForm action={createDrivingLesson}>
          <SelectField label="Студент" name="studentId" options={options} hint={options.length ? undefined : "Нет студентов с оплаченными занятиями вождения"} />
          <SelectField label="Инструктор" name="teacherId" options={teachers} />
          {viewer.role === "ADMIN" && <SelectField label="Филиал" name="branchId" options={branches} />}
          <DateTimeFields date={addDays(todayLocal(), 1)} time="10:00" duration={60} />
          <Field label="Комментарий"><input name="notes" className={inputCls} placeholder="Например: автодром, город" /></Field>
          <div><SubmitButton>Записать</SubmitButton></div>
        </ActionForm>
      </Card>
    </>
  );
}
