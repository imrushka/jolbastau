import { requireSection } from "@/lib/lms/access";
import { createStudent } from "../../_actions/students";
import { ActionForm, SubmitButton } from "../../_ui/form";
import { Card, PageHeader } from "../../_ui/ui";
import { StudentFields } from "../fields";

export default async function NewStudentPage() {
  await requireSection("students");
  return (
    <>
      <PageHeader title="Новый студент" subtitle="Занятия добавляются через продажу, а в группу студента записывает менеджер филиала" />
      <Card className="max-w-2xl">
        <ActionForm action={createStudent}>
          <StudentFields />
          <div>
            <SubmitButton>Создать</SubmitButton>
          </div>
        </ActionForm>
      </Card>
    </>
  );
}
