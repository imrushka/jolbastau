import { redirect } from "next/navigation";
import { requireSection } from "@/lib/lms/access";
import { createTeacher } from "../../_actions/teachers";
import { ActionForm, SubmitButton } from "../../_ui/form";
import { Card, PageHeader } from "../../_ui/ui";
import { TeacherFields } from "../fields";

export default async function NewTeacherPage() {
  const viewer = await requireSection("teachers");
  if (viewer.role !== "ADMIN") redirect("/dashboard/teachers");
  return (
    <>
      <PageHeader title="Новый преподаватель" />
      <Card className="max-w-2xl">
        <ActionForm action={createTeacher}>
          <TeacherFields />
          <div>
            <SubmitButton>Создать</SubmitButton>
          </div>
        </ActionForm>
      </Card>
    </>
  );
}
