import { prisma } from "@/lib/prisma";
import { requireSection, ROLE_LABEL } from "@/lib/lms/access";
import { createStaff, deleteStaff, updateStaff } from "../_actions/staff";
import { ActionForm, ConfirmButton, SubmitButton } from "../_ui/form";
import { Card, Field, inputCls, PageHeader } from "../_ui/ui";

const ROLES = ["ADMIN", "BRANCH_MANAGER", "SALES"] as const;

export default async function StaffPage() {
  const viewer = await requireSection("staff");
  const [users, branches] = await Promise.all([
    prisma.user.findMany({ where: { role: { in: [...ROLES] } }, orderBy: [{ role: "asc" }, { name: "asc" }], include: { branch: true } }),
    prisma.branch.findMany({ orderBy: { name: "asc" } }),
  ]);

  const branchSelect = (value?: string | null) => (
    <select name="branchId" defaultValue={value ?? ""} className={inputCls}>
      <option value="">— филиал (для менеджера филиала) —</option>
      {branches.map((b) => (
        <option key={b.id} value={b.id}>{b.name}</option>
      ))}
    </select>
  );
  // There is one main administrator; the form can neither add another nor turn someone into one.
  const roleSelect = (value?: string) => value === "ADMIN" ? (
    <>
      <input type="hidden" name="role" value="ADMIN" />
      <p className="flex items-center px-1 text-sm font-medium text-gray-700">{ROLE_LABEL.ADMIN}</p>
    </>
  ) : (
    <select name="role" defaultValue={value ?? "SALES"} className={inputCls}>
      {ROLES.filter((r) => r !== "ADMIN").map((r) => (
        <option key={r} value={r}>{ROLE_LABEL[r]}</option>
      ))}
    </select>
  );

  return (
    <>
      <PageHeader title="Сотрудники" subtitle="Менеджеры филиалов и менеджеры по продажам. Главный администратор один; логины преподавателей — в их карточках." />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
        <div className="flex flex-col gap-3">
          {users.map((u) => (
            <div key={u.id} className="rounded-2xl border border-gray-200 bg-white p-4">
              <div className="mb-3 flex items-baseline justify-between gap-3">
                <div>
                  <p className="font-medium">{u.name ?? "—"} {u.id === viewer.id && <span className="text-xs text-gray-400">(вы)</span>}</p>
                  <p className="text-sm text-gray-500">{u.email}</p>
                </div>
                {u.id !== viewer.id && (
                  <ActionForm action={deleteStaff}>
                    <input type="hidden" name="id" value={u.id} />
                    <ConfirmButton>Удалить</ConfirmButton>
                  </ActionForm>
                )}
              </div>
              <ActionForm action={updateStaff} className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_1fr_1fr_auto] sm:items-start">
                <input type="hidden" name="id" value={u.id} />
                {roleSelect(u.role)}
                {u.role === "ADMIN" ? <span /> : branchSelect(u.branchId)}
                <input name="password" type="password" placeholder="Новый пароль" autoComplete="new-password" className={inputCls} />
                <SubmitButton variant="secondary">Сохранить</SubmitButton>
              </ActionForm>
            </div>
          ))}
        </div>

        <Card title="Добавить сотрудника" className="h-fit">
          <ActionForm action={createStaff} resetOnSuccess>
            <Field label="Имя"><input name="name" required className={inputCls} /></Field>
            <Field label="Email"><input name="email" type="email" required className={inputCls} /></Field>
            <Field label="Пароль" hint="Минимум 8 символов"><input name="password" type="password" required autoComplete="new-password" className={inputCls} /></Field>
            <Field label="Роль">{roleSelect()}</Field>
            <Field label="Филиал">{branchSelect()}</Field>
            <div><SubmitButton>Добавить</SubmitButton></div>
          </ActionForm>
        </Card>
      </div>
    </>
  );
}
