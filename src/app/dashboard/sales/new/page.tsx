import { prisma } from "@/lib/prisma";
import { requireSection } from "@/lib/lms/access";
import { sellableBranches } from "@/lib/lms/order-view";
import { todayLocal } from "@/lib/lms/time";
import { createOrder } from "../../_actions/orders";
import { ActionForm, SubmitButton } from "../../_ui/form";
import { SelectField, StudentPicker } from "../../_ui/pickers";
import { Card, LinkButton, PageHeader } from "../../_ui/ui";
import { OrderFields } from "../order-fields";

export default async function NewSalePage({ searchParams }: PageProps<"/dashboard/sales/new">) {
  const viewer = await requireSection("sales");
  const sp = await searchParams;
  const studentId = typeof sp.student === "string" ? sp.student : null;
  const leadId = typeof sp.lead === "string" ? sp.lead : null;

  const [students, branches, managers] = await Promise.all([
    prisma.student.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
    sellableBranches(viewer),
    viewer.role === "ADMIN"
      ? prisma.user.findMany({ where: { role: { in: ["SALES", "ADMIN", "BRANCH_MANAGER"] } }, select: { id: true, name: true, email: true }, orderBy: { name: "asc" } })
      : Promise.resolve([]),
  ]);

  return (
    <>
      <PageHeader title="Новая продажа" subtitle="Заказ можно оформить с предоплатой: клиент сразу становится студентом, а сделка переходит на этап «Предоплата»" />
      {branches.length === 0 ? (
        <Card className="max-w-2xl">
          <p className="text-sm text-gray-600">Продавать пока нечего: нет филиала с прайсом. Администратор создаёт филиал (очный или онлайн) в разделе «Филиалы» — прайс появляется вместе с ним.</p>
          {viewer.role === "ADMIN" && <div className="mt-3"><LinkButton href="/dashboard/branches/new">Создать филиал</LinkButton></div>}
        </Card>
      ) : (
        <Card className="max-w-2xl">
          <ActionForm action={createOrder}>
            {leadId && <input type="hidden" name="leadId" value={leadId} />}
            <StudentPicker students={students} value={studentId} />
            <OrderFields branches={branches} branchId={viewer.branchId} withPayment canManual={viewer.role === "ADMIN" || viewer.role === "BRANCH_MANAGER"} today={todayLocal()} />
            {viewer.role === "ADMIN" && (
              <SelectField label="Менеджер" name="managerId" options={managers.map((m) => ({ id: m.id, name: m.name ?? m.email ?? m.id }))} value={viewer.id} />
            )}
            <div><SubmitButton>Оформить заказ</SubmitButton></div>
          </ActionForm>
        </Card>
      )}
    </>
  );
}
