import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { branchFilter, requireSection, type Viewer } from "@/lib/lms/access";
import { getBalances } from "@/lib/lms/queries";
import { monthRange } from "@/lib/lms/payroll";
import { addDays, fmtMoney, fmtRange, fmtTime, parseLocal, todayLocal } from "@/lib/lms/time";
import { Badge, Card, LESSON_TYPE_LABEL, LESSON_TYPE_TONE, LinkButton, PageHeader, Stat } from "./_ui/ui";

export default async function DashboardHome() {
  const viewer = await requireSection("dashboard");
  if (viewer.role === "TEACHER" || viewer.role === "STUDENT") return <PersonalHome viewer={viewer} />;

  const scope = branchFilter(viewer);
  const today = todayLocal();
  const dayFrom = parseLocal(today, "00:00");
  const dayTo = parseLocal(addDays(today, 1), "00:00");
  const weekTo = parseLocal(addDays(today, 7), "00:00");
  const month = monthRange();
  const salesScope = viewer.role === "SALES" ? { managerId: viewer.id } : scope;
  const now = new Date();
  const twoWeeksAgo = new Date(now.getTime() - 14 * 864e5);

  const [studentCount, activeMembers, todayLessons, trialsAhead, monthSales, theoryBuyers, recentTrials] = await Promise.all([
    prisma.student.count(),
    prisma.groupMembership.count({ where: { leftAt: null, ...(scope.branchId ? { group: { branchId: scope.branchId } } : {}) } }),
    prisma.lesson.findMany({
      where: { ...scope, startsAt: { gte: dayFrom, lt: dayTo } },
      include: { teacher: true, room: true, group: true, attendances: { include: { student: true } } },
      orderBy: { startsAt: "asc" },
    }),
    prisma.lesson.findMany({
      where: { ...scope, type: "TRIAL", status: "SCHEDULED", startsAt: { gte: now, lt: weekTo } },
      include: { teacher: true, attendances: { include: { student: true } } },
      orderBy: { startsAt: "asc" },
    }),
    prisma.sale.aggregate({ where: { ...salesScope, createdAt: { gte: month.from, lt: month.to } }, _sum: { amount: true }, _count: true }),
    // Students who bought theory but are not in any group right now.
    prisma.student.findMany({
      where: { sales: { some: { theoryClasses: { gt: 0 } } }, memberships: { none: { leftAt: null } } },
      select: { id: true, name: true, phone: true },
      take: 50,
    }),
    // Trial attendees from the last 2 weeks who haven't bought anything yet.
    prisma.lesson.findMany({
      where: { ...scope, type: "TRIAL", status: "SCHEDULED", endsAt: { lte: now, gte: twoWeeksAgo }, attendances: { some: { student: { sales: { none: {} } } } } },
      include: { attendances: { include: { student: true } } },
      orderBy: { startsAt: "desc" },
      take: 10,
    }),
  ]);
  const balances = await getBalances(theoryBuyers.map((s) => s.id));
  const waiting = theoryBuyers.filter((s) => (balances.get(s.id)?.theory.remaining ?? 0) > 0);

  return (
    <>
      <PageHeader
        title="Дашборд"
        subtitle={new Intl.DateTimeFormat("ru-RU", { weekday: "long", day: "numeric", month: "long", timeZone: "Asia/Almaty" }).format(new Date())}
        actions={
          <>
            <LinkButton href="/dashboard/sales/new">Новая продажа</LinkButton>
            <LinkButton href="/dashboard/sales?tab=trials" variant="secondary">Записать на пробное</LinkButton>
          </>
        }
      />

      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Студентов в базе" value={studentCount} hint={`${activeMembers} учатся в группах`} />
        <Stat label="Занятий сегодня" value={todayLessons.filter((l) => l.status === "SCHEDULED").length} />
        <Stat label="Пробных на 7 дней" value={trialsAhead.length} />
        <Stat
          label={viewer.role === "SALES" ? `Мои продажи · ${month.label}` : `Выручка · ${month.label}`}
          value={fmtMoney(monthSales._sum.amount ?? 0)}
          hint={`${monthSales._count} продаж`}
        />
      </div>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
        <Card title="Сегодня" actions={<Link href="/dashboard/schedule?view=day" className="text-xs text-gray-500 hover:underline">Расписание →</Link>}>
          {todayLessons.length === 0 ? (
            <p className="text-sm text-gray-400">Сегодня занятий нет</p>
          ) : (
            <ul className="divide-y divide-gray-100 text-sm">
              {todayLessons.map((l) => (
                <li key={l.id} className={`flex flex-wrap items-center justify-between gap-2 py-2.5 ${l.status === "CANCELLED" ? "opacity-50 line-through" : ""}`}>
                  <Link href={`/dashboard/lessons/${l.id}`} className="flex items-center gap-3 hover:underline">
                    <span className="w-24 font-medium">{fmtTime(l.startsAt)}–{fmtTime(l.endsAt)}</span>
                    <span>{l.group?.name ?? l.attendances[0]?.student.name ?? "—"}</span>
                  </Link>
                  <span className="flex items-center gap-2 text-gray-500">
                    {l.teacher.name}{l.room && ` · ${l.room.name}`}
                    <Badge tone={LESSON_TYPE_TONE[l.type]}>{LESSON_TYPE_LABEL[l.type]}</Badge>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <div className="flex flex-col gap-6">
          <Card title="Ближайшие пробные">
            {trialsAhead.length === 0 ? (
              <p className="text-sm text-gray-400">Нет записей</p>
            ) : (
              <ul className="divide-y divide-gray-100 text-sm">
                {trialsAhead.slice(0, 8).map((t) => (
                  <li key={t.id} className="py-2">
                    <Link href={`/dashboard/lessons/${t.id}`} className="font-medium hover:underline">{t.attendances[0]?.student.name ?? "—"}</Link>
                    <p className="text-xs text-gray-500">{fmtRange(t.startsAt, t.endsAt)} · {t.teacher.name}</p>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          {recentTrials.length > 0 && (
            <Card title="Были на пробном, но не купили">
              <ul className="divide-y divide-gray-100 text-sm">
                {recentTrials.map((t) => {
                  const st = t.attendances[0]?.student;
                  if (!st) return null;
                  return (
                    <li key={t.id} className="flex items-center justify-between gap-2 py-2">
                      <div>
                        <Link href={`/dashboard/students/${st.id}`} className="font-medium hover:underline">{st.name}</Link>
                        <p className="text-xs text-gray-500">{st.phone ?? "без телефона"}</p>
                      </div>
                      <Link href={`/dashboard/sales/new?student=${st.id}`} className="text-xs font-medium underline">Продажа</Link>
                    </li>
                  );
                })}
              </ul>
            </Card>
          )}

          {viewer.role !== "SALES" && (
            <Card title={`Ждут группу · ${waiting.length}`}>
              {waiting.length === 0 ? (
                <p className="text-sm text-gray-400">Все оплатившие теорию распределены</p>
              ) : (
                <ul className="divide-y divide-gray-100 text-sm">
                  {waiting.slice(0, 10).map((s) => (
                    <li key={s.id} className="flex justify-between py-2">
                      <Link href={`/dashboard/students/${s.id}`} className="font-medium hover:underline">{s.name}</Link>
                      <span className="text-xs text-gray-500">теория: {balances.get(s.id)!.theory.remaining}</span>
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

async function PersonalHome({ viewer }: { viewer: Viewer }) {
  const where =
    viewer.role === "TEACHER"
      ? viewer.teacherId ? { teacherId: viewer.teacherId } : null
      : viewer.studentId ? { attendances: { some: { studentId: viewer.studentId } } } : null;

  const lessons = where
    ? await prisma.lesson.findMany({
        where: { ...where, status: "SCHEDULED", endsAt: { gte: new Date() } },
        include: { branch: true, room: true, group: true, teacher: true, attendances: { include: { student: true } } },
        orderBy: { startsAt: "asc" },
        take: 20,
      })
    : [];

  return (
    <>
      <PageHeader title="Дашборд" subtitle={`Здравствуйте, ${viewer.name}`} actions={viewer.role === "TEACHER" && <LinkButton href="/dashboard/schedule">Моё расписание</LinkButton>} />
      <Card title="Ближайшие занятия">
        {!where ? (
          <p className="text-sm text-gray-500">Ваш аккаунт ещё не привязан к профилю. Обратитесь к администратору.</p>
        ) : lessons.length === 0 ? (
          <p className="text-sm text-gray-400">Нет запланированных занятий</p>
        ) : (
          <ul className="divide-y divide-gray-100 text-sm">
            {lessons.map((l) => (
              <li key={l.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                {viewer.role === "TEACHER" ? (
                  <Link href={`/dashboard/lessons/${l.id}`} className="font-medium hover:underline">{fmtRange(l.startsAt, l.endsAt)}</Link>
                ) : (
                  <span className="font-medium">{fmtRange(l.startsAt, l.endsAt)}</span>
                )}
                <span className="flex items-center gap-2 text-gray-500">
                  {l.group?.name ?? (viewer.role === "TEACHER" ? l.attendances[0]?.student.name : l.teacher.name)} · {l.branch.name}{l.room && ` · ${l.room.name}`}
                  <Badge tone={LESSON_TYPE_TONE[l.type]}>{LESSON_TYPE_LABEL[l.type]}</Badge>
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  );
}
