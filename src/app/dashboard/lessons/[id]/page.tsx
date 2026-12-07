import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { canManageBranch, requireSection } from "@/lib/lms/access";
import { localParts, fmtRange } from "@/lib/lms/time";
import { deleteLesson, setAttendance, setLessonStatus, updateLesson } from "../../_actions/lessons";
import { ActionForm, AutoSubmitSelect, ConfirmButton, SubmitButton } from "../../_ui/form";
import { DateTimeFields, RoomField, SelectField } from "../../_ui/pickers";
import { ATTENDANCE_LABEL, Badge, Card, Field, inputCls, LESSON_TYPE_LABEL, LESSON_TYPE_TONE, PageHeader } from "../../_ui/ui";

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
      attendances: { include: { student: true }, orderBy: { student: { name: "asc" } } },
    },
  });
  if (!lesson) notFound();
  if (viewer.role === "TEACHER" && lesson.teacherId !== viewer.teacherId) redirect("/dashboard/schedule");

  const canEdit = canManageBranch(viewer, lesson.branchId) || (viewer.role === "SALES" && lesson.type === "TRIAL");
  const canMark = canEdit || (viewer.role === "TEACHER" && lesson.teacherId === viewer.teacherId);
  const cancelled = lesson.status === "CANCELLED";
  const minutes = (lesson.endsAt.getTime() - lesson.startsAt.getTime()) / 60_000;
  const start = localParts(lesson.startsAt);

  const [teachers, rooms] = canEdit
    ? await Promise.all([
        prisma.teacher.findMany({
          where: { active: true, ...(lesson.type === "THEORY" ? { canTheory: true } : lesson.type === "DRIVING" ? { canDriving: true } : {}) },
          orderBy: { name: "asc" },
        }),
        prisma.room.findMany({ where: { branchId: lesson.branchId }, include: { branch: true }, orderBy: { name: "asc" } }),
      ])
    : [[], []];

  return (
    <>
      <PageHeader
        title={lesson.group ? `${lesson.group.name}${lesson.number ? ` · занятие №${lesson.number}` : ""}` : `${LESSON_TYPE_LABEL[lesson.type]} · ${lesson.attendances[0]?.student.name ?? ""}`}
        subtitle={
          <span className="flex flex-wrap items-center gap-2">
            <Badge tone={LESSON_TYPE_TONE[lesson.type]}>{LESSON_TYPE_LABEL[lesson.type]}</Badge>
            {cancelled && <Badge tone="red">Отменено</Badge>}
            <span>{fmtRange(lesson.startsAt, lesson.endsAt)} · {minutes} мин · {lesson.branch.name}{lesson.room && ` · ${lesson.room.name}`} · {lesson.teacher.name}</span>
          </span>
        }
        actions={lesson.group && <Link href={`/dashboard/groups/${lesson.group.id}`} className="text-sm text-gray-600 hover:underline">К группе →</Link>}
      />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_400px]">
        <Card title={`Участники · ${lesson.attendances.length}${lesson.room && lesson.type === "THEORY" ? ` из ${lesson.room.capacity}` : ""}`}>
          {lesson.attendances.length === 0 ? (
            <p className="text-sm text-gray-400">Никто не записан</p>
          ) : (
            <ul className="divide-y divide-gray-100 text-sm">
              {lesson.attendances.map((a) => (
                <li key={a.id} className="flex items-center justify-between gap-3 py-2">
                  <Link href={`/dashboard/students/${a.studentId}`} className="font-medium hover:underline">{a.student.name}</Link>
                  {canMark && !cancelled ? (
                    <ActionForm action={setAttendance}>
                      <input type="hidden" name="id" value={a.id} />
                      <AutoSubmitSelect name="status" defaultValue={a.status} className="rounded-md border border-gray-200 bg-white px-2 py-1 text-xs">
                        {Object.entries(ATTENDANCE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                      </AutoSubmitSelect>
                    </ActionForm>
                  ) : (
                    <Badge>{ATTENDANCE_LABEL[a.status]}</Badge>
                  )}
                </li>
              ))}
            </ul>
          )}
          <p className="mt-4 text-xs text-gray-500">
            Прошедшее занятие списывается с баланса студента, если он был или не пришёл. «Уважительная причина» и отмена занятия не списывают.
          </p>
          {lesson.notes && <p className="mt-4 rounded-lg bg-gray-50 p-3 text-sm text-gray-700">{lesson.notes}</p>}
        </Card>

        {canEdit && (
          <div className="flex flex-col gap-6">
            <Card title="Перенести / изменить">
              <ActionForm action={updateLesson}>
                <input type="hidden" name="id" value={lesson.id} />
                <DateTimeFields date={start.date} time={start.time} duration={minutes} showDuration={lesson.type !== "TRIAL"} />
                <SelectField label="Преподаватель" name="teacherId" options={teachers} value={lesson.teacherId} />
                <RoomField rooms={rooms} value={lesson.roomId} required={lesson.type === "THEORY"} />
                <Field label="Комментарий"><input name="notes" defaultValue={lesson.notes ?? ""} className={inputCls} /></Field>
                <div><SubmitButton>Сохранить</SubmitButton></div>
              </ActionForm>
            </Card>
            <Card title="Статус">
              <div className="flex flex-wrap gap-2">
                <ActionForm action={setLessonStatus}>
                  <input type="hidden" name="id" value={lesson.id} />
                  <input type="hidden" name="status" value={cancelled ? "SCHEDULED" : "CANCELLED"} />
                  <SubmitButton variant="secondary">{cancelled ? "Вернуть занятие" : "Отменить занятие"}</SubmitButton>
                </ActionForm>
                {!lesson.groupId && (
                  <ActionForm action={deleteLesson}>
                    <input type="hidden" name="id" value={lesson.id} />
                    <ConfirmButton>Удалить</ConfirmButton>
                  </ActionForm>
                )}
              </div>
            </Card>
          </div>
        )}
      </div>
    </>
  );
}
