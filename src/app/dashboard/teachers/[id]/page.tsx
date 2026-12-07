import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireSection } from "@/lib/lms/access";
import { minutesTaught, monthRange, pay } from "@/lib/lms/payroll";
import { fmtMoney, fmtRange } from "@/lib/lms/time";
import { deleteTeacher, updateTeacher } from "../../_actions/teachers";
import { ActionForm, ConfirmButton, SubmitButton } from "../../_ui/form";
import { Badge, Card, LESSON_TYPE_LABEL, LESSON_TYPE_TONE, PageHeader, Stat } from "../../_ui/ui";
import { TeacherFields } from "../fields";

export default async function TeacherPage({ params }: PageProps<"/dashboard/teachers/[id]">) {
  const { id } = await params;
  const viewer = await requireSection("teachers");
  const teacher = await prisma.teacher.findUnique({
    where: { id },
    include: {
      user: { select: { email: true } },
      groups: { include: { branch: true }, orderBy: { firstLessonAt: "desc" } },
    },
  });
  if (!teacher) notFound();

  const month = monthRange();
  const minutes = (await minutesTaught(month.from, month.to, [teacher.id])).get(teacher.id) ?? 0;
  const upcoming = await prisma.lesson.findMany({
    where: { teacherId: teacher.id, startsAt: { gte: new Date() }, status: "SCHEDULED" },
    include: { group: true, branch: true, attendances: { include: { student: true } } },
    orderBy: { startsAt: "asc" },
    take: 15,
  });
  const isAdmin = viewer.role === "ADMIN";

  return (
    <>
      <PageHeader title={teacher.name} subtitle={teacher.phone ?? undefined} actions={<Link href={`/dashboard/schedule?teacher=${teacher.id}`} className="text-sm text-gray-600 hover:underline">Расписание преподавателя →</Link>} />

      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <Stat label="Ставка в час" value={fmtMoney(teacher.hourlyRate)} />
        <Stat label={`Часов за ${month.label}`} value={(minutes / 60).toLocaleString("ru-RU", { maximumFractionDigits: 1 })} />
        {isAdmin && <Stat label="К оплате" value={fmtMoney(pay(minutes, teacher.hourlyRate))} hint="Проведённые занятия × ставка" />}
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        {isAdmin && (
          <Card title="Данные">
            <ActionForm action={updateTeacher}>
              <input type="hidden" name="id" value={teacher.id} />
              <TeacherFields t={teacher} email={teacher.user?.email} />
              <div>
                <SubmitButton>Сохранить</SubmitButton>
              </div>
            </ActionForm>
            <ActionForm action={deleteTeacher} className="mt-4">
              <input type="hidden" name="id" value={teacher.id} />
              <div>
                <ConfirmButton>Удалить преподавателя</ConfirmButton>
              </div>
            </ActionForm>
          </Card>
        )}

        <div className="flex flex-col gap-6">
          <Card title="Группы">
            {teacher.groups.length === 0 ? (
              <p className="text-sm text-gray-400">Нет групп</p>
            ) : (
              <ul className="divide-y divide-gray-100 text-sm">
                {teacher.groups.map((g) => (
                  <li key={g.id} className="flex justify-between py-2">
                    <Link href={`/dashboard/groups/${g.id}`} className="font-medium hover:underline">{g.name}</Link>
                    <span className="text-gray-500">{g.branch.name}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Card title="Ближайшие занятия">
            {upcoming.length === 0 ? (
              <p className="text-sm text-gray-400">Нет запланированных занятий</p>
            ) : (
              <ul className="divide-y divide-gray-100 text-sm">
                {upcoming.map((l) => (
                  <li key={l.id} className="flex items-center justify-between gap-3 py-2">
                    <Link href={`/dashboard/lessons/${l.id}`} className="hover:underline">{fmtRange(l.startsAt, l.endsAt)}</Link>
                    <span className="flex items-center gap-2 text-gray-500">
                      {l.group?.name ?? l.attendances[0]?.student.name}
                      <Badge tone={LESSON_TYPE_TONE[l.type]}>{LESSON_TYPE_LABEL[l.type]}</Badge>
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
