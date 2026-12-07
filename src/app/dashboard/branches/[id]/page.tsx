import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { canManageBranch, requireSection } from "@/lib/lms/access";
import { createRoom, deleteBranch, deleteRoom, updateBranch, updateRoom } from "../../_actions/branches";
import { ActionForm, ConfirmButton, SubmitButton } from "../../_ui/form";
import { Badge, Card, inputCls, LinkButton, PageHeader } from "../../_ui/ui";
import { BranchFields } from "../fields";

export default async function BranchPage({ params }: PageProps<"/dashboard/branches/[id]">) {
  const { id } = await params;
  const viewer = await requireSection("branches");
  if (!canManageBranch(viewer, id)) redirect("/dashboard/branches");

  const branch = await prisma.branch.findUnique({
    where: { id },
    include: {
      rooms: { orderBy: [{ trialPriority: { sort: "asc", nulls: "last" } }, { name: "asc" }], include: { _count: { select: { groups: true } } } },
      groups: { orderBy: { firstLessonAt: "desc" }, include: { teacher: true, room: true, _count: { select: { memberships: { where: { leftAt: null } } } } } },
      managers: { select: { name: true, email: true } },
    },
  });
  if (!branch) notFound();

  return (
    <>
      <PageHeader
        title={branch.name}
        subtitle={branch.address}
        actions={<LinkButton href={`/dashboard/schedule?branch=${branch.id}`} variant="secondary">Расписание филиала</LinkButton>}
      />

      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Данные филиала">
          <ActionForm action={updateBranch}>
            <input type="hidden" name="id" value={branch.id} />
            <BranchFields b={branch} />
            <div>
              <SubmitButton>Сохранить</SubmitButton>
            </div>
          </ActionForm>
          <p className="mt-5 text-sm text-gray-500">
            Менеджеры: {branch.managers.length ? branch.managers.map((m) => m.name ?? m.email).join(", ") : "не назначены"}
          </p>
          {viewer.role === "ADMIN" && (
            <ActionForm action={deleteBranch} className="mt-4">
              <input type="hidden" name="id" value={branch.id} />
              <div>
                <ConfirmButton>Удалить филиал</ConfirmButton>
              </div>
            </ActionForm>
          )}
        </Card>

        <div className="flex flex-col gap-6">
          <Card title="Аудитории">
            <p className="mb-4 text-sm text-gray-500">
              Вместимость — сколько студентов помещается (преподаватель не считается). «Пробные» — приоритет аудитории для пробных занятий:
              1 занимается первой, затем 2 и т.д.; пусто — аудитория для пробных не используется. Изменения применяются сразу.
            </p>
            <div className="flex flex-col gap-2">
              {branch.rooms.map((r) => (
                <div key={r.id} className="flex flex-wrap items-center gap-2 rounded-xl border border-gray-200 p-3">
                  <ActionForm action={updateRoom} className="flex flex-1 flex-wrap items-center gap-2">
                    <input type="hidden" name="id" value={r.id} />
                    <input name="name" defaultValue={r.name} className={`${inputCls} min-w-0 flex-1`} aria-label="Название" />
                    <label className="flex items-center gap-1 text-xs text-gray-500">
                      мест
                      <input name="capacity" type="number" min={1} defaultValue={r.capacity} className={`${inputCls} w-20`} aria-label="Вместимость" />
                    </label>
                    <label className="flex items-center gap-1 text-xs text-gray-500">
                      пробные №
                      <input name="trialPriority" type="number" min={1} defaultValue={r.trialPriority ?? ""} placeholder="—" className={`${inputCls} w-16`} aria-label="Приоритет для пробных" />
                    </label>
                    <SubmitButton variant="secondary" size="sm">Сохранить</SubmitButton>
                  </ActionForm>
                  <ActionForm action={deleteRoom}>
                    <input type="hidden" name="id" value={r.id} />
                    <ConfirmButton>Удалить</ConfirmButton>
                  </ActionForm>
                </div>
              ))}
              {branch.rooms.length === 0 && <p className="text-sm text-gray-400">Аудиторий пока нет</p>}
            </div>

            <ActionForm action={createRoom} className="mt-4 flex flex-wrap items-end gap-2 border-t border-gray-100 pt-4" resetOnSuccess>
              <input type="hidden" name="branchId" value={branch.id} />
              <label className="flex flex-1 flex-col gap-1 text-sm">
                <span className="font-medium text-gray-700">Новая аудитория</span>
                <input name="name" required placeholder="Аудитория 1" className={inputCls} />
              </label>
              <label className="flex w-24 flex-col gap-1 text-sm">
                <span className="font-medium text-gray-700">Мест</span>
                <input name="capacity" type="number" min={1} required defaultValue={12} className={inputCls} />
              </label>
              <label className="flex w-28 flex-col gap-1 text-sm">
                <span className="font-medium text-gray-700">Пробные №</span>
                <input name="trialPriority" type="number" min={1} placeholder="—" className={inputCls} />
              </label>
              <SubmitButton>Добавить</SubmitButton>
            </ActionForm>
          </Card>

          <Card title="Группы филиала">
            {branch.groups.length === 0 ? (
              <p className="text-sm text-gray-400">Групп пока нет</p>
            ) : (
              <ul className="divide-y divide-gray-100">
                {branch.groups.map((g) => (
                  <li key={g.id} className="flex items-center justify-between py-2 text-sm">
                    <Link href={`/dashboard/groups/${g.id}`} className="font-medium hover:underline">
                      {g.name}
                    </Link>
                    <span className="flex items-center gap-2 text-gray-500">
                      {g._count.memberships > g.room.capacity && <Badge tone="red">переполнена {g._count.memberships}/{g.room.capacity}</Badge>}
                      {g.teacher?.name ?? "без преподавателя"} · {g.room.name}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </>
  );
}
