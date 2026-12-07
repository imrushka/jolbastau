import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { branchFilter, requireSection } from "@/lib/lms/access";
import { fmtDateTime } from "@/lib/lms/time";
import { createTask, setTaskStatus } from "../_actions/tasks";
import { ActionForm, AutoSubmitSelect, SubmitButton } from "../_ui/form";
import { SelectField } from "../_ui/pickers";
import { Badge, Card, Field, inputCls, PageHeader } from "../_ui/ui";

const COLUMNS = [
  { key: "NEW", title: "Новые", tone: "bg-sky-500" },
  { key: "IN_PROGRESS", title: "В работе", tone: "bg-amber-500" },
  { key: "DONE", title: "Готово", tone: "bg-emerald-500" },
] as const;

const KIND = {
  MISSING_STUDENT: { label: "Нет в карточке", tone: "violet" },
  OVERBOOKED: { label: "Переполнение", tone: "red" },
  OTHER: { label: "Задача", tone: "gray" },
} as const;

export default async function TasksPage({ searchParams }: PageProps<"/dashboard/tasks">) {
  const viewer = await requireSection("tasks");
  const sp = await searchParams;
  const scope = branchFilter(viewer);
  const branchParam = typeof sp.branch === "string" ? sp.branch : "";
  const branches = await prisma.branch.findMany({ where: scope.branchId ? { id: scope.branchId } : {}, orderBy: { name: "asc" } });
  const branchId = scope.branchId ?? (branchParam || undefined);
  const now = new Date();
  const doneSince = new Date(now.getTime() - 30 * 864e5);

  const tasks = await prisma.task.findMany({
    where: {
      ...(branchId ? { branchId } : {}),
      OR: [{ status: { not: "DONE" } }, { completedAt: { gte: doneSince } }],
    },
    include: { branch: true, author: { select: { name: true } }, lesson: { select: { id: true, startsAt: true } }, group: { select: { id: true, name: true } } },
    orderBy: { createdAt: "desc" }, // newest on top of each pile
  });

  return (
    <>
      <PageHeader
        title="Задачи"
        subtitle="Задачи менеджера филиала. Новые сверху; «Готово» — за последние 30 дней."
        actions={
          viewer.role === "ADMIN" && (
            <form method="get">
              <AutoSubmitSelect name="branch" defaultValue={branchParam} className="rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm">
                <option value="">Все филиалы</option>
                {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </AutoSubmitSelect>
            </form>
          )
        }
      />

      <div className="grid gap-4 lg:grid-cols-[repeat(3,minmax(0,1fr))_300px]">
        {COLUMNS.map((col) => {
          const items = tasks.filter((t) => t.status === col.key);
          return (
            <section key={col.key} className="flex min-h-[300px] flex-col rounded-2xl bg-gray-100/80 p-3">
              <header className="mb-3 flex items-center gap-2 px-1">
                <span className={`h-2 w-2 rounded-full ${col.tone}`} />
                <h2 className="text-sm font-semibold">{col.title}</h2>
                <span className="ml-auto rounded-full bg-white px-2 text-xs text-gray-500">{items.length}</span>
              </header>
              <div className="flex flex-col gap-2">
                {items.length === 0 && <p className="px-1 py-6 text-center text-xs text-gray-400">Пусто</p>}
                {items.map((t) => (
                  <article key={t.id} className={`rounded-xl border border-gray-200 bg-white p-3 shadow-sm ${col.key === "DONE" ? "opacity-70" : ""}`}>
                    <div className="mb-1 flex items-center gap-2">
                      <Badge tone={KIND[t.kind].tone}>{KIND[t.kind].label}</Badge>
                      {t.branch && viewer.role === "ADMIN" && <span className="text-xs text-gray-400">{t.branch.name}</span>}
                    </div>
                    <p className="text-sm font-medium leading-snug">{t.title}</p>
                    {t.body && <p className="mt-1 text-xs leading-relaxed text-gray-600">{t.body}</p>}
                    <div className="mt-2 flex flex-wrap gap-x-3 text-xs">
                      {t.lesson && <Link href={`/dashboard/lessons/${t.lesson.id}`} className="text-gray-900 underline">Занятие</Link>}
                      {t.group && <Link href={`/dashboard/groups/${t.group.id}`} className="text-gray-900 underline">Группа «{t.group.name}»</Link>}
                    </div>
                    <p className="mt-2 text-[11px] text-gray-400">
                      {fmtDateTime(t.createdAt)}{t.author?.name && ` · ${t.author.name}`}
                    </p>
                    <div className="mt-2 flex gap-1.5">
                      {COLUMNS.filter((c) => c.key !== col.key).map((c) => (
                        <ActionForm key={c.key} action={setTaskStatus}>
                          <input type="hidden" name="id" value={t.id} />
                          <input type="hidden" name="status" value={c.key} />
                          <SubmitButton variant="secondary" size="sm">→ {c.title}</SubmitButton>
                        </ActionForm>
                      ))}
                    </div>
                  </article>
                ))}
              </div>
            </section>
          );
        })}

        <Card title="Новая задача" className="h-fit">
          <ActionForm action={createTask} resetOnSuccess>
            <Field label="Что сделать"><input name="title" required className={inputCls} /></Field>
            <Field label="Подробности"><textarea name="body" rows={3} className={inputCls} /></Field>
            {viewer.role === "ADMIN" && <SelectField label="Филиал" name="branchId" options={branches} required={false} placeholder="— без филиала —" />}
            <div><SubmitButton>Добавить</SubmitButton></div>
          </ActionForm>
        </Card>
      </div>
    </>
  );
}
