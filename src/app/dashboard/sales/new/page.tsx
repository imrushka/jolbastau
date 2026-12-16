import { prisma } from "@/lib/prisma";
import { requireSection } from "@/lib/lms/access";
import { sellableBranches } from "@/lib/lms/order-view";
import { NO_SELLER, NO_SELLER_LABEL, SELLER_ROLES } from "@/lib/lms/seller";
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
      ? prisma.user.findMany({ where: { role: { in: [...SELLER_ROLES] } }, select: { id: true, name: true, email: true }, orderBy: { name: "asc" } })
      : Promise.resolve([]),
  ]);

  const walkInHint = "Клиент пришёл в филиал или на автодром сам. Продажа считается в выручке, но не идёт никому в план и процент. Сделку и доплату ведёт ответственный за филиал; нужен телефон клиента.";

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
              <SelectField
                label="Кто продал" name="managerId" placeholder="— выберите: менеджер или без менеджера —"
                options={[{ id: NO_SELLER, name: NO_SELLER_LABEL }, ...managers.map((m) => ({ id: m.id, name: m.name ?? m.email ?? m.id }))]}
                hint={`«Без менеджера»: ${walkInHint}`}
              />
            )}
            {viewer.role === "BRANCH_MANAGER" && (
              <fieldset>
                <legend className="mb-1.5 text-sm font-medium text-gray-700">Кто продал</legend>
                <div className="flex flex-col gap-2">
                  <label className="flex items-start gap-2 text-sm">
                    <input type="radio" name="managerId" value={viewer.id} defaultChecked className="mt-0.5 h-4 w-4 accent-gray-900" />
                    <span><span className="font-medium">Я — {viewer.name}</span><span className="block text-gray-500">Клиент из воронки: продажа идёт в ваш план и процент.</span></span>
                  </label>
                  <label className="flex items-start gap-2 text-sm">
                    <input type="radio" name="managerId" value={NO_SELLER} className="mt-0.5 h-4 w-4 accent-gray-900" />
                    <span><span className="font-medium">{NO_SELLER_LABEL}</span><span className="block text-gray-500">{walkInHint}</span></span>
                  </label>
                </div>
              </fieldset>
            )}
            <div><SubmitButton>Оформить заказ</SubmitButton></div>
          </ActionForm>
        </Card>
      )}
    </>
  );
}
