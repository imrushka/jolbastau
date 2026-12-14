import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { canManageBranch, requireSection } from "@/lib/lms/access";
import { fmtDateTime, fmtHours, fmtMoney, fmtRange, fmtTime, localParts } from "@/lib/lms/time";
import { addStudentToLesson, deleteLesson, setLessonStatus, submitCard, updateLesson } from "../../_actions/lessons";
import { trialState } from "@/lib/lms/trial-rules";
import { TrialRowActions } from "../../trials/parts";
import { TrialPatch } from "../../_ui/trial-bits";
import { Select } from "../../_ui/controls";
import { ActionForm, ConfirmButton, SubmitButton } from "../../_ui/form";
import { DateTimeFields, RoomField, SelectField } from "../../_ui/pickers";
import { Badge, Card, Field, inputCls, LESSON_TYPE_LABEL, LESSON_TYPE_TONE, PageHeader, toOptions } from "../../_ui/ui";

export default async function LessonPage({ params }: PageProps<"/dashboard/lessons/[id]">) {
  const { id } = await params;
  const viewer = await requireSection("schedule");
  const lesson = await prisma.lesson.findUnique({
    where: { id },
    include: {
      branch: true,
      room: true,
      teacher: true,
      group: true,
      cardSubmittedBy: { select: { name: true } },
      rescheduledTo: { select: { id: true } },
      attendances: { include: { student: true }, orderBy: { student: { name: "asc" } } },
      changes: { include: { author: { select: { name: true } } }, orderBy: { createdAt: "desc" }, take: 10 },
    },
  });
  if (!lesson) notFound();
  if (viewer.role === "TEACHER" && lesson.teacherId !== viewer.teacherId) redirect("/dashboard/schedule");

  const manager = canManageBranch(viewer, lesson.branchId);
  const canEdit = manager || (viewer.role === "SALES" && lesson.type === "TRIAL");
  const canMark = manager || (viewer.role === "TEACHER" && lesson.teacherId === viewer.teacherId);
  const now = new Date();
  const ended = lesson.endsAt <= now;
  const cancelled = lesson.status === "CANCELLED";
  const minutes = (lesson.endsAt.getTime() - lesson.startsAt.getTime()) / 60_000;
  const start = localParts(lesson.startsAt);
  const trial = trialState({ ...lesson, attendance: lesson.attendances[0]?.status ?? null }, now);

  const [teachers, rooms, students] = await Promise.all([
    canEdit && !ended
      ? prisma.teacher.findMany({
          where: { active: true, ...(lesson.type === "THEORY" ? { canTheory: true } : lesson.type === "DRIVING" ? { canDriving: true } : {}) },
          orderBy: { name: "asc" },
        })
      : Promise.resolve([]),
    canEdit && !ended ? prisma.room.findMany({ where: { branchId: lesson.branchId }, include: { branch: true }, orderBy: { name: "asc" } }) : Promise.resolve([]),
    manager && lesson.type === "THEORY"
      ? prisma.student.findMany({ where: { attendances: { none: { lessonId: lesson.id } } }, select: { id: true, name: true }, orderBy: { name: "asc" } })
      : Promise.resolve([]),
  ]);

  const title = lesson.group
    ? `${lesson.group.name}${lesson.number ? ` · занятие №${lesson.number}` : ""}`
    : `${LESSON_TYPE_LABEL[lesson.type]} · ${lesson.attendances[0]?.student.name ?? ""}`;

  return (
    <>
      <PageHeader
        title={title}
        subtitle={
          <span className="flex flex-wrap items-center gap-2">
            <Badge tone={LESSON_TYPE_TONE[lesson.type]}>{LESSON_TYPE_LABEL[lesson.type]}</Badge>
            {cancelled && <Badge tone="red">Отменено</Badge>}
            {lesson.cardSubmittedAt && lesson.type !== "TRIAL" && <Badge tone="green">Проведено</Badge>}
            <span>
              {fmtRange(lesson.startsAt, lesson.endsAt)} · {minutes < 60 ? `${minutes} мин` : fmtHours(minutes)} · {lesson.branch.name}
              {lesson.room && ` · ${lesson.room.name}`} · {lesson.teacher?.name ?? "преподаватель не назначен"}
            </span>
          </span>
        }
        actions={lesson.group && <Link href={`/dashboard/groups/${lesson.group.id}`} className="text-sm text-gray-600 hover:underline">К группе →</Link>}
      />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_400px]">
        <div className="flex flex-col gap-6">
          {lesson.type === "TRIAL" ? (
          <Card title="Пробный урок">
            <div className="flex flex-wrap items-center gap-2">
              <TrialPatch state={trial} />
              <span className="text-sm text-gray-700">{lesson.attendances[0]?.student.name ?? "клиент"}</span>
            </div>
            <p className="mt-2 text-sm text-gray-500">
              У пробного нет карточки посещаемости, и сам он не закрывается: менеджер отмечает, был клиент или не пришёл. «Был» переводит сделку в «Принимают решение», «Не пришёл» — в «Пробный не пройден», откуда его можно перенести. Преподавателю оплачивается только проведённый пробный.
              {!canEdit && " Отметку ставит менеджер — скажите ему, как прошёл пробный."}
            </p>
            {canEdit && (
              <div className="mt-3 flex">
                <TrialRowActions
                  id={lesson.id}
                  state={trial}
                  name={lesson.attendances[0]?.student.name ?? "клиент"}
                  was={`${fmtRange(lesson.startsAt, lesson.endsAt)}${lesson.teacher ? ` · ${lesson.teacher.name}` : ""}`}
                  branchId={lesson.branchId}
                  replaced={!!lesson.rescheduledTo || !!lesson.cancelReason?.startsWith("DEAL_CLOSED")}
                  canEdit
                  noReason={trial === "NO_SHOW" && !lesson.noShowReason}
                />
              </div>
            )}
            {lesson.cardSubmittedAt && lesson.paidMinutes != null && lesson.paidRate != null && (viewer.role === "ADMIN" || viewer.role === "TEACHER") && (
              <p className="mt-4 text-xs text-gray-500">
                Оплата преподавателю: {lesson.paidMinutes} мин × {fmtMoney(lesson.paidRate)}/ч = {fmtMoney(Math.round((lesson.paidMinutes * lesson.paidRate) / 60))}
              </p>
            )}
          </Card>
          ) : (
          <Card title="Карточка посещаемости">
            {cancelled ? (
              <p className="text-sm text-gray-500">Занятие отменено — карточка не нужна.</p>
            ) : !ended ? (
              <>
                <p className="text-sm text-gray-500">Карточка откроется после окончания занятия, в {fmtTime(lesson.endsAt)}.</p>
                <Roster names={lesson.attendances.map((a) => a.student.name)} />
              </>
            ) : !lesson.teacher ? (
              <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">На занятие не был назначен преподаватель — карточку сдать нельзя.</p>
            ) : canMark ? (
              <ActionForm action={submitCard} resetOnSuccess>
                <input type="hidden" name="lessonId" value={lesson.id} />
                {lesson.cardSubmittedAt ? (
                  <p className="text-sm text-emerald-700">
                    Сдана {fmtDateTime(lesson.cardSubmittedAt)}{lesson.cardSubmittedBy?.name && ` · ${lesson.cardSubmittedBy.name}`}. Можно исправить отметки.
                  </p>
                ) : (
                  <p className="text-sm text-gray-600">Отметьте каждого студента. После сдачи занятие засчитывается преподавателю, а у студентов списывается занятие.</p>
                )}
                {lesson.attendances.length === 0 ? (
                  <p className="text-sm text-gray-400">В системе никто не записан на это занятие.</p>
                ) : (
                  <ul className="divide-y divide-gray-100 rounded-xl border border-gray-200">
                    {lesson.attendances.map((a) => (
                      <li key={a.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5">
                        <span className="font-medium">{a.student.name}</span>
                        <span className="flex gap-1.5">
                          <Mark name={`att_${a.id}`} value="PRESENT" checked={a.status === "PRESENT"} tone="green">Был</Mark>
                          <Mark name={`att_${a.id}`} value="ABSENT" checked={a.status === "ABSENT"} tone="red">Не был</Mark>
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
                {lesson.type === "THEORY" && (
                  <Field label="Был на занятии, но нет в списке" hint="По одному имени на строку — менеджер филиала получит задачу добавить студента">
                    <textarea name="missing" rows={2} className={inputCls} placeholder="Имя Фамилия, телефон" />
                  </Field>
                )}
                <div>
                  <SubmitButton>{lesson.cardSubmittedAt ? "Сохранить исправления" : "Сдать карточку"}</SubmitButton>
                </div>
              </ActionForm>
            ) : (
              <p className="text-sm text-gray-500">{lesson.cardSubmittedAt ? `Сдана ${fmtDateTime(lesson.cardSubmittedAt)}` : "Ожидает отметки преподавателя"}</p>
            )}

            {lesson.cardSubmittedAt && lesson.paidMinutes != null && lesson.paidRate != null && (viewer.role === "ADMIN" || viewer.role === "TEACHER") && (
              <p className="mt-4 text-xs text-gray-500">
                Оплата преподавателю: {lesson.paidMinutes} мин × {fmtMoney(lesson.paidRate)}/ч = {fmtMoney(Math.round((lesson.paidMinutes * lesson.paidRate) / 60))}
              </p>
            )}
          </Card>
          )}

          {manager && lesson.type === "THEORY" && (
            <Card title="Добавить студента на это занятие">
              <ActionForm action={addStudentToLesson} className="flex flex-wrap items-end gap-2">
                <input type="hidden" name="lessonId" value={lesson.id} />
                <label className="flex min-w-60 flex-1 flex-col gap-1 text-sm">
                  <span className="font-medium text-gray-700">Студент</span>
                  <Select name="studentId" required defaultValue="" options={[{ value: "", label: "— выберите —" }, ...toOptions(students)]} />
                </label>
                <SubmitButton variant="secondary">Добавить</SubmitButton>
              </ActionForm>
              <p className="mt-2 text-xs text-gray-500">Для прошедшего занятия студент сразу отмечается как присутствовавший.</p>
            </Card>
          )}

          {lesson.notes && <Card title="Комментарий"><p className="text-sm text-gray-700">{lesson.notes}</p></Card>}
        </div>

        {canEdit && (
          <div className="flex flex-col gap-6">
            {!ended && (
              <Card title="Перенести / изменить">
                <ActionForm action={updateLesson}>
                  <input type="hidden" name="id" value={lesson.id} />
                  <DateTimeFields date={start.date} time={start.time} duration={minutes} showDuration={lesson.type !== "TRIAL"} />
                  <SelectField
                    label="Преподаватель"
                    name="teacherId"
                    options={teachers}
                    value={lesson.teacherId}
                    required={lesson.type !== "THEORY"}
                    placeholder={lesson.type === "THEORY" ? "— не назначен —" : undefined}
                  />
                  <RoomField rooms={rooms} value={lesson.roomId} required={lesson.type === "THEORY"} />
                  <Field label="Комментарий"><input name="notes" defaultValue={lesson.notes ?? ""} className={inputCls} /></Field>
                  <p className="text-xs text-gray-500">
                    Проверяются занятость аудитории, преподавателя и студентов, часы работы филиала и шаг 30 минут.
                    {lesson.groupId && " Занятие — часть курса группы: удлинить его можно только за счёт часов, которые ещё не стоят в расписании."}
                  </p>
                  <div><SubmitButton>Сохранить</SubmitButton></div>
                </ActionForm>
              </Card>
            )}
            {!lesson.cardSubmittedAt && (
              <Card title="Статус">
                <div className="flex flex-wrap gap-2">
                  <ActionForm action={setLessonStatus}>
                    <input type="hidden" name="id" value={lesson.id} />
                    <input type="hidden" name="status" value={cancelled ? "SCHEDULED" : "CANCELLED"} />
                    <SubmitButton variant="secondary">{cancelled ? "Вернуть занятие" : "Отменить занятие"}</SubmitButton>
                  </ActionForm>
                  {!lesson.groupId && lesson.type !== "TRIAL" && (
                    <ActionForm action={deleteLesson}>
                      <input type="hidden" name="id" value={lesson.id} />
                      <ConfirmButton>Удалить</ConfirmButton>
                    </ActionForm>
                  )}
                </div>
                {lesson.groupId && !cancelled && <p className="mt-2 text-xs text-gray-500">При отмене часы занятия возвращаются в курс группы — их можно поставить на другой день.</p>}
                {lesson.type === "TRIAL" && <p className="mt-2 text-xs text-gray-500">Отменить с причиной или перенести пробный удобнее в разделе <a href="/dashboard/trials?when=all" className="underline">«Пробные»</a> или в чате клиента — там остаётся история и считается число переносов.</p>}
              </Card>
            )}
            {lesson.changes.length > 0 && (
              <Card title="Изменения">
                <ul className="flex flex-col gap-2 text-sm">
                  {lesson.changes.map((c) => (
                    <li key={c.id}>
                      <p>{c.summary}</p>
                      <p className="text-xs text-gray-500">{fmtDateTime(c.createdAt)}{c.author?.name && ` · ${c.author.name}`}</p>
                    </li>
                  ))}
                </ul>
              </Card>
            )}
          </div>
        )}
      </div>
    </>
  );
}

function Roster({ names }: { names: string[] }) {
  if (names.length === 0) return <p className="mt-3 text-sm text-gray-400">Никто не записан</p>;
  return (
    <ul className="mt-3 flex flex-wrap gap-2">
      {names.map((n, i) => (
        <li key={i} className="rounded-full bg-gray-100 px-3 py-1 text-sm">{n}</li>
      ))}
    </ul>
  );
}

function Mark({ name, value, checked, tone, children }: { name: string; value: string; checked: boolean; tone: "green" | "red"; children: React.ReactNode }) {
  const on = tone === "green" ? "peer-checked:border-emerald-600 peer-checked:bg-emerald-600" : "peer-checked:border-red-600 peer-checked:bg-red-600";
  return (
    <label className="cursor-pointer">
      <input type="radio" name={name} value={value} defaultChecked={checked} required className="peer sr-only" />
      <span className={`inline-flex rounded-lg border border-gray-300 px-3 py-1.5 text-sm font-medium text-gray-600 transition-colors peer-checked:text-white ${on} peer-focus-visible:ring-2 peer-focus-visible:ring-gray-900/20`}>
        {children}
      </span>
    </label>
  );
}
