import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireSection } from "@/lib/lms/access";
import { createBranch } from "../../_actions/branches";
import { ActionForm, SubmitButton } from "../../_ui/form";
import { Card, PageHeader } from "../../_ui/ui";
import { BranchFields } from "../fields";

export default async function NewBranchPage() {
  const viewer = await requireSection("branches");
  if (viewer.role !== "ADMIN") redirect("/dashboard/branches");
  const staff = await prisma.user.findMany({ where: { role: { in: ["ADMIN", "BRANCH_MANAGER", "SALES"] } }, select: { id: true, name: true, email: true }, orderBy: { name: "asc" } });
  return (
    <>
      <PageHeader title="Новый филиал" />
      <Card className="max-w-2xl">
        <ActionForm action={createBranch}>
          <BranchFields admin staff={staff.map((u) => ({ id: u.id, name: u.name ?? u.email ?? u.id }))} />
          <div>
            <SubmitButton>Создать</SubmitButton>
          </div>
        </ActionForm>
      </Card>
    </>
  );
}
