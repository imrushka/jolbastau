import { redirect } from "next/navigation";
import { requireSection } from "@/lib/lms/access";
import { createBranch } from "../../_actions/branches";
import { ActionForm, SubmitButton } from "../../_ui/form";
import { Card, PageHeader } from "../../_ui/ui";
import { BranchFields } from "../fields";

export default async function NewBranchPage() {
  const viewer = await requireSection("branches");
  if (viewer.role !== "ADMIN") redirect("/dashboard/branches");
  return (
    <>
      <PageHeader title="Новый филиал" />
      <Card className="max-w-2xl">
        <ActionForm action={createBranch}>
          <BranchFields admin />
          <div>
            <SubmitButton>Создать</SubmitButton>
          </div>
        </ActionForm>
      </Card>
    </>
  );
}
