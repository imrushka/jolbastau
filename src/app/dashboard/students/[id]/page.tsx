import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { branchFilter, canManageBranch, requireSection } from "@/lib/lms/access";
import { computeBalance, type KindBalance } from "@/lib/lms/balance";
import { addDays, fmtDate, fmtDateTime, fmtMoney, fmtRange, todayLocal } from "@/lib/lms/time";
import { addStudentToGroup, removeStudentFromGroup } from "../../_actions/groups";
import { createDrivingLesson } from "../../_actions/lessons";
import { createRefund, deleteSale, deleteStudent, updateStudent } from "../../_actions/students";
import { ActionForm, ConfirmButton, SubmitButton } from "../../_ui/form";
import { DateTimeFields, SelectField } from "../../_ui/pickers";
import { ATTENDANCE_LABEL, Badge, Card, Field, inputCls, LESSON_TYPE_LABEL, LESSON_TYPE_TONE, LinkButton, PageHeader } from "../../_ui/ui";
import { StudentFields } from "../fields";

export default async function StudentPage({ params }: PageProps<"/dashboard/students/[id]">) {
  const { id } = await params;
  const viewer = await requireSection("students");

  const student = await prisma.student.findUnique({
    where: { id },
    include: {
      memberships: { include: { group: { include: { branch: true, teacher: true } } }, orderBy: { joinedAt: "desc" } },
      sales: { include: { manager: { select: { name: true } }, branch: true }, orderBy: { createdAt: "desc" } },
      refunds: { include: { author: { select: { name: true } } }, orderBy: { createdAt: "desc" } },
      attendances: {
        include: { lesson: { include: { teacher: true, group: true, branch: true } } },
        orderBy: { lesson: { startsAt: "desc" } },
      },
    },
  });
  if (!student) notFound();

  const balance = computeBalance(student);
  const current = student.memberships.find((m) => !m.leftAt) ?? null;
  const canEnroll = viewer.role === "ADMIN" || viewer.role === "BRANCH_MANAGER";
  const now = new Date();
  const upcoming = student.attendances.filter((a) => a.lesson.endsAt > now).reverse();
  const past = student.attendances.filter((a) => a.lesson.endsAt <= now);

  const [groups, teachers, branches] = canEnroll
    ? await Promise.all([
        prisma.group.findMany({
          where: { ...branchFilter(viewer), lessons: { some: { startsAt: { gt: now } } } },
          include: { branch: true, room: true, _count: { select: { memberships: { where: { leftAt: null } } } } },
          orderBy: { name: "asc" },
        }),
        prisma.teacher.findMany({ where: { active: true, canDriving: true }, orderBy: { name: "asc" } }),
        prisma.branch.findMany({ where: branchFilter(viewer).branchId ? { id: viewer.branchId! } : {}, orderBy: { name: "asc" } }),
      ])
    : [[], [], []];

  return (
    <>
      <PageHeader
        title={student.name}
        subtitle={[student.phone, student.iin && `ИИН ${student.iin}`].filter(Boolean).join(" · ") || undefined}
        actions={<LinkButton href={`/dashboard/sales/new?student=${student.id}`}>Новая продажа</LinkButton>}
      />

      <div className="mb-6 grid gap-4 md:grid-cols-2">
        <BalanceCard title="Теория" b={balance.theory} />
        <BalanceCard title="Вождение" b={balance.driving} />
      </div>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_420px]">
        <div className="flex flex-col gap-6">
          <Card title="Группа">
            {current ? (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <Link href={`/dashboard/groups/${current.group.id}`} className="font-medium hover:underline">{current.group.name}</Link>
                  <p className="text-sm text-gray-500">
                    {current.group.branch.name} · {current.group.teacher?.name ?? "преподаватель не назначен"} · с {fmtDate(current.joinedAt)}
                  </p>
                </div>
                {canManageBranch(viewer, current.group.branchId) && (
                  <ActionForm action={removeStudentFromGroup}>
                    <input type="hidden" name="membershipId" value={current.id} />
                    <ConfirmButton>Убрать из группы</ConfirmButton>
                  </ActionForm>
                )}
              </div>
            ) : (
              <p className="text-sm text-gray-500">Сейчас не в группе.</p>
            )}

            {canEnroll && (
              <ActionForm action={addStudentToGroup} className="mt-4 flex flex-wrap items-end gap-2 border-t border-gray-100 pt-4">
                <input type="hidden" name="studentId" value={student.id} />
                <label className="flex min-w-60 flex-1 flex-col gap-1 text-sm">
                  <span className="font-medium text-gray-700">{current ? "Перевести в группу" : "Записать в группу"}</span>
                  <select name="groupId" required className={inputCls} defaultValue="">
                    <option value="">— выберите группу —</option>
                    {groups
                      .filter((g) => g.id !== current?.groupId)
                      .map((g) => (
                        <option key={g.id} value={g.id} disabled={g._count.memberships >= g.room.capacity}>
                          {g.name} · {g.branch.name} · {g._count.memberships}/{g.room.capacity}
                        </option>
                      ))}
                  </select>
                </label>
                <SubmitButton>{current ? "Перевести" : "Записать"}</SubmitButton>
              </ActionForm>
            )}

            {student.memberships.some((m) => m.leftAt) && (
              <div className="mt-4 border-t border-gray-100 pt-3">
                <p className="mb-1 text-xs font-medium uppercase tracking-wide text-gray-400">История</p>
                <ul className="text-sm text-gray-600">
                  {student.memberships.filter((m) => m.leftAt).map((m) => (
                    <li key={m.id}>
                      <Link href={`/dashboard/groups/${m.group.id}`} className="hover:underline">{m.group.name}</Link> · {fmtDate(m.joinedAt)} — {fmtDate(m.leftAt!)}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </Card>

          <Card title={`Занятия · впереди ${upcoming.length}, прошло ${past.length}`}>
            <LessonList items={[...upcoming, ...past]} now={now} />
          </Card>

          <Card title="Продажи">
            {student.sales.length === 0 ? (
              <p className="text-sm text-gray-400">Покупок пока нет</p>
            ) : (
              <ul className="divide-y divide-gray-100 text-sm">
                {student.sales.map((s) => (
                  <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5">
                    <div>
                      <p className="font-medium">{fmtMoney(s.amount)}</p>
                      <p className="text-gray-500">
                        {[
                          s.theoryClasses && `теория ×${s.theoryClasses}`,
                          s.drivingClasses && `вождение ×${s.drivingClasses}`,
                          s.spravka && "справка 073У",
                          s.pddSubscription && "подписка ПДД",
                        ].filter(Boolean).join(", ")}
                      </p>
                      <p className="text-xs text-gray-400">
                        {fmtDateTime(s.createdAt)} · {s.manager?.name ?? "—"}{s.branch && ` · ${s.branch.name}`}{s.note && ` · ${s.note}`}
                      </p>
                    </div>
                    {viewer.role === "ADMIN" && (
                      <ActionForm action={deleteSale}>
                        <input type="hidden" name="id" value={s.id} />
                        <ConfirmButton>Удалить</ConfirmButton>
                      </ActionForm>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>

        <div className="flex flex-col gap-6">
          {canEnroll && (
            <Card title="Записать на вождение">
              <ActionForm action={createDrivingLesson}>
                <input type="hidden" name="studentId" value={student.id} />
                <input type="hidden" name="back" value="student" />
                <SelectField label="Инструктор" name="teacherId" options={teachers} />
                {viewer.role === "ADMIN" && <SelectField label="Филиал" name="branchId" options={branches} />}
                <DateTimeFields date={addDays(todayLocal(), 1)} time="10:00" duration={60} />
                <div>
                  <SubmitButton>Записать</SubmitButton>
                </div>
                <p className="text-xs text-gray-500">Свободно для записи: {Math.max(0, balance.driving.available)}</p>
              </ActionForm>
            </Card>
          )}

          <Card title="Данные студента">
            <ActionForm action={updateStudent}>
              <input type="hidden" name="id" value={student.id} />
              <StudentFields s={student} />
              <div><SubmitButton>Сохранить</SubmitButton></div>
            </ActionForm>
            {viewer.role === "ADMIN" && (
              <ActionForm action={deleteStudent} className="mt-4">
                <input type="hidden" name="id" value={student.id} />
                <div><ConfirmButton>Удалить студента со всей историей</ConfirmButton></div>
              </ActionForm>
            )}
          </Card>

          <Card title="Возврат неиспользованных занятий">
            <ActionForm action={createRefund} resetOnSuccess>
              <input type="hidden" name="studentId" value={student.id} />
              <div className="grid grid-cols-2 gap-3">
                <Field label="Теория" hint={`до ${Math.max(0, balance.theory.available)}`}>
                  <input name="theoryClasses" type="number" min={0} max={Math.max(0, balance.theory.available)} defaultValue={0} className={inputCls} />
                </Field>
                <Field label="Вождение" hint={`до ${Math.max(0, balance.driving.available)}`}>
                  <input name="drivingClasses" type="number" min={0} max={Math.max(0, balance.driving.available)} defaultValue={0} className={inputCls} />
                </Field>
              </div>
              <Field label="Сумма возврата, ₸"><input name="amount" type="number" min={0} required className={inputCls} /></Field>
              <Field label="Причина"><input name="reason" className={inputCls} /></Field>
              <div><SubmitButton variant="secondary">Оформить возврат</SubmitButton></div>
            </ActionForm>
            {student.refunds.length > 0 && (
              <ul className="mt-4 divide-y divide-gray-100 border-t border-gray-100 text-sm">
                {student.refunds.map((r) => (
                  <li key={r.id} className="py-2">
                    <p className="font-medium">−{fmtMoney(r.amount)}</p>
                    <p className="text-gray-500">
                      {[r.theoryClasses && `теория ×${r.theoryClasses}`, r.drivingClasses && `вождение ×${r.drivingClasses}`].filter(Boolean).join(", ")}
                      {r.reason && ` · ${r.reason}`}
                    </p>
                    <p className="text-xs text-gray-400">{fmtDateTime(r.createdAt)} · {r.author?.name ?? "—"}</p>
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

function BalanceCard({ title, b }: { title: string; b: KindBalance }) {
  const cells = [
    ["Куплено", b.purchased - b.refunded],
    ["Списано", b.used],
    ["Забронировано", b.scheduled],
    ["Можно записать", Math.max(0, b.available)],
  ] as const;
  return (
    <div className="rounded-2xl border border-gray-200 bg-white p-5">
      <div className="flex items-baseline justify-between">
        <p className="text-sm font-semibold">{title}</p>
        <p className="text-sm text-gray-500">осталось <span className="text-lg font-semibold text-gray-900">{b.remaining}</span></p>
      </div>
      <div className="mt-3 grid grid-cols-4 gap-2 text-center">
        {cells.map(([label, v]) => (
          <div key={label} className="rounded-xl bg-gray-50 py-2">
            <p className="text-lg font-semibold">{v}</p>
            <p className="text-[11px] text-gray-500">{label}</p>
          </div>
        ))}
      </div>
      {b.available < 0 && <p className="mt-2 text-xs text-amber-700">Запланировано на {-b.available} больше, чем оплачено</p>}
    </div>
  );
}

type AttendanceRow = {
  id: string;
  status: keyof typeof ATTENDANCE_LABEL;
  lesson: { id: string; type: keyof typeof LESSON_TYPE_LABEL; status: string; startsAt: Date; endsAt: Date; cardSubmittedAt: Date | null; teacher: { name: string } | null; group: { name: string } | null; branch: { name: string } };
};

function LessonList({ items, now }: { items: AttendanceRow[]; now: Date }) {
  if (items.length === 0) return <p className="text-sm text-gray-400">Занятий пока нет</p>;
  return (
    <ul className="max-h-[420px] divide-y divide-gray-100 overflow-y-auto text-sm">
      {items.map((a) => {
        const l = a.lesson;
        const cancelled = l.status === "CANCELLED";
        return (
          <li key={a.id} className={`flex flex-wrap items-center justify-between gap-2 py-2 ${l.endsAt <= now ? "text-gray-500" : ""}`}>
            <Link href={`/dashboard/lessons/${l.id}`} className={`hover:underline ${cancelled ? "line-through" : ""}`}>{fmtRange(l.startsAt, l.endsAt)}</Link>
            <span className="flex items-center gap-2">
              <span className="text-gray-500">{l.group?.name ?? l.teacher?.name} · {l.branch.name}</span>
              <Badge tone={LESSON_TYPE_TONE[l.type]}>{LESSON_TYPE_LABEL[l.type]}</Badge>
              {cancelled ? (
                <Badge tone="red">отменено</Badge>
              ) : l.cardSubmittedAt ? (
                <Badge tone={a.status === "PRESENT" ? "green" : "red"}>{ATTENDANCE_LABEL[a.status]}</Badge>
              ) : l.endsAt <= now ? (
                <Badge tone="amber">ждёт карточку</Badge>
              ) : null}
            </span>
          </li>
        );
      })}
    </ul>
  );
}
