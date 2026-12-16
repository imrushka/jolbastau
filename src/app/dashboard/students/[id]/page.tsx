import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { branchFilter, canManageBranch, canSee, requireSection } from "@/lib/lms/access";
import { computeBalance, type KindBalance } from "@/lib/lms/balance";
import { CERT_LABEL, certState, contentsText, ORDER_STATUS_LABEL, orderState } from "@/lib/lms/pricing";
import { addDays, fmtDate, fmtDateTime, fmtHours, fmtMoney, fmtRange, hoursNumber, todayLocal } from "@/lib/lms/time";
import { addStudentToGroup, removeStudentFromGroup } from "../../_actions/groups";
import { createDrivingLesson } from "../../_actions/lessons";
import { createRefund, deleteStudent, updateStudent } from "../../_actions/students";
import { Select } from "../../_ui/controls";
import { ActionForm, ConfirmButton, SubmitButton } from "../../_ui/form";
import { DateTimeFields, SelectField } from "../../_ui/pickers";
import { ATTENDANCE_LABEL, Badge, Card, Field, inputCls, LESSON_TYPE_LABEL, LESSON_TYPE_TONE, LinkButton, PageHeader } from "../../_ui/ui";
import { StudentFields } from "../fields";

const DRIVING_BOOKING = false;
/** The refund-of-hours form is switched off for now; refunds already recorded stay visible. */
const REFUND_FORM = false;

export default async function StudentPage({ params }: PageProps<"/dashboard/students/[id]">) {
  const { id } = await params;
  const viewer = await requireSection("students");

  const student = await prisma.student.findUnique({
    where: { id },
    include: {
      memberships: { include: { group: { include: { branch: true, teacher: true } } }, orderBy: { joinedAt: "desc" } },
      sales: { include: { manager: { select: { name: true } }, branch: true, payments: true }, orderBy: { createdAt: "desc" } },
      refunds: { include: { author: { select: { name: true } } }, orderBy: { createdAt: "desc" } },
      attendances: {
        include: { lesson: { include: { teacher: true, group: true, branch: true } } },
        orderBy: { lesson: { startsAt: "desc" } },
      },
    },
  });
  if (!student) notFound();
  // The client's latest deal: its panel holds the WhatsApp chat.
  const chatLead = await prisma.lead.findFirst({ where: { contact: { studentId: id } }, orderBy: { createdAt: "desc" }, select: { id: true } });

  const balance = computeBalance({ ...student, sales: student.sales.filter((s) => !s.cancelledAt) });
  const orders = student.sales.map((s) => ({ s, st: orderState(s) }));
  const active = orders.filter((o) => o.st.status !== "CANCELLED");
  const sum = (f: (s: (typeof orders)[number]["s"]) => number) => active.reduce((n, o) => n + f(o.s), 0);
  const owes = active.reduce((n, o) => n + o.st.due, 0);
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
        prisma.branch.findMany({ where: { online: false, autodrom: false, ...(branchFilter(viewer).branchId ? { id: viewer.branchId! } : {}) }, orderBy: { name: "asc" } }),
      ])
    : [[], [], []];

  return (
    <>
      <PageHeader
        title={student.name}
        subtitle={[student.phone, student.iin && `ИИН ${student.iin}`].filter(Boolean).join(" · ") || undefined}
        actions={
          <>
            {chatLead && canSee(viewer, "leads") && <LinkButton href={`/dashboard/leads?lead=${chatLead.id}`} variant="secondary">Чат и сделка</LinkButton>}
            <LinkButton href={`/dashboard/students/${student.id}/history`} variant="secondary">История клиента</LinkButton>
            <LinkButton href={`/dashboard/sales/new?student=${student.id}`}>Новая продажа</LinkButton>
          </>
        }
      />

      {active.length > 0 && (
        <div className="mb-4 flex flex-wrap gap-x-6 gap-y-2 rounded-2xl border border-gray-200 bg-white px-5 py-4 text-sm">
          {([
            ["Теория", active.some((o) => o.s.theoryFormat === "OFFLINE") ? "очно" : active.some((o) => o.s.theoryFormat === "ONLINE") ? "онлайн" : "нет"],
            ["Автодром", `${sum((s) => s.drivingClasses)} ч`],
            ["Город", `${sum((s) => s.cityHours)} ч`],
            ["Своя машина", `${sum((s) => s.ownCarHours)} ч`],
            ["Коробка", active.find((o) => o.s.transmission)?.s.transmission === "MANUAL" ? "механика" : active.find((o) => o.s.transmission) ? "автомат" : "—"],
            ["Инструктор", { ANY: "любой", FEMALE: "женщина", MALE: "мужчина" }[active.find((o) => o.s.instructorPref !== "ANY")?.s.instructorPref ?? "ANY"]],
            ["Тесты ПДД", active.some((o) => o.s.pddSubscription) ? "да" : "нет"],
            ["Справка 073у", active.some((o) => o.s.spravka) ? "да" : "нет"],
          ] as const).map(([label, value]) => (
            <div key={label}><p className="text-xs text-gray-500">{label}</p><p className="font-semibold">{value}</p></div>
          ))}
          <div className="ml-auto text-right"><p className="text-xs text-gray-500">Долг</p><p className={`font-semibold ${owes > 0 ? "text-red-700" : "text-emerald-700"}`}>{owes > 0 ? fmtMoney(owes) : "нет"}</p></div>
        </div>
      )}

      <div className="mb-6 grid gap-4 md:grid-cols-2">
        <BalanceCard title="Теория в группе (часы)" b={balance.theory} />
        <BalanceCard title="Автодром с инструктором (часы)" b={balance.driving} />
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
                  <Select
                    name="groupId"
                    required
                    defaultValue=""
                    options={[
                      { value: "", label: "— выберите группу —" },
                      ...groups
                        .filter((g) => g.id !== current?.groupId)
                        .map((g) => ({
                          value: g.id,
                          label: `${g.name} · ${g.branch.name} · ${g._count.memberships}/${g.room.capacity}`,
                          disabled: g._count.memberships >= g.room.capacity,
                        })),
                    ]}
                  />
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

          <Card title="Заказы и оплаты">
            {orders.length === 0 ? (
              <p className="text-sm text-gray-400">Покупок пока нет</p>
            ) : (
              <ul className="divide-y divide-gray-100 text-sm">
                {orders.map(({ s, st }) => {
                  const cert = certState(s, st.status, s.branch?.certDays ?? 75);
                  return (
                    <li key={s.id} className={`flex flex-wrap items-start justify-between gap-3 py-2.5 ${st.status === "CANCELLED" ? "text-gray-400" : ""}`}>
                      <div className="min-w-0">
                        <p className="font-medium">{contentsText(s) || "—"}</p>
                        <p className="text-gray-500">
                          {s.packageName ? `Пакет «${s.packageName}» · ` : ""}{fmtMoney(s.amount)}{s.discountPct > 0 && ` (скидка ${s.discountPct}%)`}
                          {st.status === "PREPAID" && <> · внесено {fmtMoney(st.paid)}, <span className="font-medium text-red-700">должен {fmtMoney(st.due)}</span></>}
                        </p>
                        <p className="text-xs text-gray-400">
                          {fmtDateTime(s.createdAt)} · {s.manager?.name ?? "без менеджера"}{s.branch && ` · ${s.branch.name}`}
                          {cert.status !== "NONE" && ` · сертификат: ${CERT_LABEL[cert.status].toLowerCase()}${cert.status === "IN_PROGRESS" ? `, ещё ${cert.daysLeft} дн.` : ""}`}
                          {s.spravka && ` · справка ${s.spravkaIssuedAt ? "выдана" : "не выдана"}`}
                          {s.pddSubscription && ` · тесты ПДД ${s.pddOpenedAt ? "открыты" : "не открыты"}`}
                        </p>
                      </div>
                      <span className="flex shrink-0 items-center gap-2">
                        <Badge tone={st.status === "PAID" ? "green" : st.status === "PREPAID" ? "amber" : st.status === "UNPAID" ? "red" : "gray"}>{ORDER_STATUS_LABEL[st.status]}</Badge>
                        <Link href={`/dashboard/sales/${s.id}`} className="text-xs font-medium underline hover:text-gray-900">Открыть</Link>
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
        </div>

        <div className="flex flex-col gap-6">
          {/* Driving is taught by a separate branch and is only counted in hours for now; the booking form returns when it is scheduled here. */}
          {DRIVING_BOOKING && canEnroll && (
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
                <p className="text-xs text-gray-500">Свободно для записи: {fmtHours(Math.max(0, balance.driving.available))}</p>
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

          {(REFUND_FORM || student.refunds.length > 0) && (
          <Card title={REFUND_FORM ? "Возврат неиспользованных часов" : "Возвраты"}>
            {REFUND_FORM && (
            <ActionForm action={createRefund} resetOnSuccess>
              <input type="hidden" name="studentId" value={student.id} />
              <div className="grid grid-cols-2 gap-3">
                <Field label="Теория, ч" hint={`до ${hoursNumber(Math.max(0, balance.theory.available))}`}>
                  <input name="theoryHours" type="number" min={0} step={0.5} max={Math.max(0, balance.theory.available) / 60} defaultValue={0} className={inputCls} />
                </Field>
                <Field label="Вождение, ч" hint={`до ${hoursNumber(Math.max(0, balance.driving.available))}`}>
                  <input name="drivingClasses" type="number" min={0} max={Math.floor(Math.max(0, balance.driving.available) / 60)} defaultValue={0} className={inputCls} />
                </Field>
              </div>
              <Field label="Сумма возврата, ₸"><input name="amount" type="number" min={0} required className={inputCls} /></Field>
              <Field label="Причина"><input name="reason" className={inputCls} /></Field>
              <div><SubmitButton variant="secondary">Оформить возврат</SubmitButton></div>
            </ActionForm>
            )}
            {student.refunds.length > 0 && (
              <ul className={`divide-y divide-gray-100 text-sm ${REFUND_FORM ? "mt-4 border-t border-gray-100" : ""}`}>
                {student.refunds.map((r) => (
                  <li key={r.id} className="py-2">
                    <p className="font-medium">−{fmtMoney(r.amount)}</p>
                    <p className="text-gray-500">
                      {[r.theoryMinutes && `теория ${fmtHours(r.theoryMinutes)}`, r.drivingClasses && `вождение ${r.drivingClasses} ч`].filter(Boolean).join(", ")}
                      {r.reason && ` · ${r.reason}`}
                    </p>
                    <p className="text-xs text-gray-400">{fmtDateTime(r.createdAt)} · {r.author?.name ?? "—"}</p>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          )}
        </div>
      </div>
    </>
  );
}

function BalanceCard({ title, b }: { title: string; b: KindBalance }) {
  const cells = [
    ["Куплено", hoursNumber(b.purchased - b.refunded)],
    ["Списано", hoursNumber(b.used)],
    ["Забронировано", hoursNumber(b.scheduled)],
    ["Можно записать", hoursNumber(Math.max(0, b.available))],
  ] as const;
  return (
    <div className="rounded-2xl border border-gray-200 bg-white p-5">
      <div className="flex items-baseline justify-between">
        <p className="text-sm font-semibold">{title}</p>
        <p className="text-sm text-gray-500">осталось <span className="text-lg font-semibold text-gray-900">{fmtHours(b.remaining)}</span></p>
      </div>
      <div className="mt-3 grid grid-cols-4 gap-2 text-center">
        {cells.map(([label, v]) => (
          <div key={label} className="rounded-xl bg-gray-50 py-2">
            <p className="text-lg font-semibold">{v}</p>
            <p className="text-[11px] text-gray-500">{label}</p>
          </div>
        ))}
      </div>
      {b.available < 0 && <p className="mt-2 text-xs text-amber-700">Запланировано на {fmtHours(-b.available)} больше, чем оплачено</p>}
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
              ) : l.endsAt <= now && l.type !== "TRIAL" ? (
                <Badge tone="amber">ждёт карточку</Badge>
              ) : null}
            </span>
          </li>
        );
      })}
    </ul>
  );
}
