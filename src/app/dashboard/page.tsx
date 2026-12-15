import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { branchFilter, requireSection, saleScope, type Viewer } from "@/lib/lms/access";
import { debtRank, GROUP_WARN_DAYS, URGENT_RANK } from "@/lib/lms/due";
import { orderState } from "@/lib/lms/pricing";
import { getBalances } from "@/lib/lms/queries";
import { loadPay } from "@/lib/lms/pay-data";
import { hours, monthRange, workload } from "@/lib/lms/payroll";
import { teacherWarning, TEACHER_WARNING_DAYS } from "@/lib/lms/schedule";
import { addDays, fmtHours, fmtMoney, fmtRange, fmtTime, parseLocal, todayLocal } from "@/lib/lms/time";
import { fmtSpan, PlanCard } from "./_ui/pay-bits";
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
  const salesScope = viewer.role === "SALES" ? { managerId: viewer.id } : saleScope(viewer);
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
    // Money actually received this month: payments and prepayments, minus refunds.
    prisma.payment.aggregate({ where: { cancelledAt: null, createdAt: { gte: month.from, lt: month.to }, sale: salesScope }, _sum: { amount: true }, _count: true }),
    // Students who bought theory but are not in any group right now.
    prisma.student.findMany({
      where: { sales: { some: { theoryMinutes: { gt: 0 }, cancelledAt: null } }, memberships: { none: { leftAt: null } } },
      select: { id: true, name: true, phone: true },
      take: 50,
    }),
    // Trial attendees from the last 2 weeks who haven't bought anything yet.
    prisma.lesson.findMany({
      where: { ...scope, type: "TRIAL", status: "SCHEDULED", cardSubmittedAt: { not: null }, noShowAt: null, endsAt: { lte: now, gte: twoWeeksAgo }, attendances: { some: { status: { not: "ABSENT" }, student: { sales: { none: {} } } } } },
      include: { attendances: { include: { student: true } } },
      orderBy: { startsAt: "desc" },
      take: 10,
    }),
  ]);
  // Debts that need a person now: the promised day has come or passed, or the debtor's group runs or is about to start.
  const urgentDebts = (await prisma.sale.findMany({
    where: { AND: [salesScope, { cancelledAt: null }, { OR: [{ dueDay: { lte: today } }, { theoryFormat: "OFFLINE", student: { memberships: { some: { leftAt: null } } } }] }] },
    select: { amount: true, cancelledAt: true, dueDay: true, theoryFormat: true, payments: { select: { amount: true, cancelledAt: true } }, student: { select: { memberships: { where: { leftAt: null }, select: { group: { select: { firstLessonAt: true } } } } } } },
  })).map((s) => {
    const st = orderState(s);
    const groupDay = s.theoryFormat === "OFFLINE" && s.student.memberships[0] ? todayLocal(s.student.memberships[0].group.firstLessonAt) : null;
    return { due: st.due, rank: st.due > 0 ? debtRank({ due: st.due, paid: st.paid, dueDay: s.dueDay, groupDay }, today) : 99 };
  }).filter((d) => d.rank <= URGENT_RANK);
  const inGroups = urgentDebts.filter((d) => d.rank <= 1).length;
  const balances = await getBalances(theoryBuyers.map((s) => s.id));
  const waiting = theoryBuyers.filter((s) => (balances.get(s.id)?.theory.remaining ?? 0) > 0);

  // Alerts for the people who run the branch.
  const manages = viewer.role === "ADMIN" || viewer.role === "BRANCH_MANAGER";
  const [noTeacherGroups, overdueCards, groupsForCapacity, openTasks] = manages
    ? await Promise.all([
        prisma.group.findMany({
          where: { ...scope, teacherId: null, firstLessonAt: { lte: new Date(now.getTime() + TEACHER_WARNING_DAYS * 864e5) }, lessons: { some: { endsAt: { gt: now } } } },
          include: { lessons: { select: { endsAt: true }, orderBy: { endsAt: "desc" }, take: 1 } },
          orderBy: { firstLessonAt: "asc" },
        }),
        prisma.lesson.findMany({
          where: { ...scope, status: "SCHEDULED", cardSubmittedAt: null, endsAt: { lte: now }, type: { not: "TRIAL" } },
          include: { teacher: true, group: true, attendances: { include: { student: true }, take: 1 } },
          orderBy: { endsAt: "asc" },
        }),
        prisma.group.findMany({ where: scope, include: { room: true, _count: { select: { memberships: { where: { leftAt: null } } } } } }),
        prisma.task.count({ where: { ...scope, status: { not: "DONE" } } }),
      ])
    : [[], [], [], 0];
  const overbooked = groupsForCapacity.filter((g) => g._count.memberships > g.room.capacity);

  // Trials whose time has passed and nobody has said how they ended.
  const unmarkedTrials = viewer.role === "ADMIN" || viewer.role === "BRANCH_MANAGER" || viewer.role === "SALES"
    ? await prisma.lesson.count({ where: { ...scope, type: "TRIAL", status: "SCHEDULED", cardSubmittedAt: null, noShowAt: null, endsAt: { lte: now } } })
    : 0;

  // Staff see what they have earned: their share of sales, shifts and bonuses.
  const pay = viewer.role === "BRANCH_MANAGER" || viewer.role === "SALES" ? await loadPay(viewer.id, month.key, today) : null;
  const payWeek = pay?.month.weeks.find((w) => w.current) ?? null;
  const monthName = month.label.replace(/\s*г\.$/, "");

  return (
    <>
      <PageHeader
        title="Дашборд"
        subtitle={new Intl.DateTimeFormat("ru-RU", { weekday: "long", day: "numeric", month: "long", timeZone: "Asia/Almaty" }).format(new Date())}
        actions={
          <>
            <LinkButton href="/dashboard/sales/new">Новая продажа</LinkButton>
            <LinkButton href="/dashboard/trials" variant="secondary">Записать на пробное</LinkButton>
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
          hint={`${monthSales._count} платежей`}
        />
      </div>

      {urgentDebts.length > 0 && (
        <Link href="/dashboard/sales?tab=debts" className="mb-6 flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-red-50 px-5 py-3 text-sm text-red-900 ring-1 ring-red-300 hover:bg-red-100">
          <span>
            <b>Долги требуют внимания: {urgentDebts.length} на {fmtMoney(urgentDebts.reduce((n, d) => n + d.due, 0))}.</b>{" "}
            {[inGroups > 0 && `В группах, которые идут или начинаются в ближайшие ${GROUP_WARN_DAYS} дня: ${inGroups}`, urgentDebts.length - inGroups > 0 && `день доплаты прошёл или сегодня: ${urgentDebts.length - inGroups}`].filter(Boolean).join("; ")}.
          </span>
          <span className="font-medium underline">Открыть долги</span>
        </Link>
      )}

      {unmarkedTrials > 0 && (
        <Link href="/dashboard/trials?when=attention&state=PENDING" className="mb-6 flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-amber-50 px-5 py-3 text-sm text-amber-900 ring-1 ring-amber-300 hover:bg-amber-100">
          <span><b>Пробные ждут отметки: {unmarkedTrials}.</b> Отметьте, был клиент или не пришёл.</span>
          <span className="font-medium underline">Отметить</span>
        </Link>
      )}

      {pay?.current && (
        <div className="mb-6 grid gap-4 lg:grid-cols-3">
          <Link href="/dashboard/pay" className="group rounded-2xl bg-gray-900 p-5 text-white transition-shadow hover:shadow-lg">
            <p className="text-xs font-medium uppercase tracking-wide text-white/60">Мой доход · {monthName}</p>
            <p className="mt-2 text-3xl font-semibold">{fmtMoney(pay.month.total)}</p>
            <dl className="mt-3 grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 text-sm text-white/80">
              <dt>Процент с продаж</dt><dd className="text-right tabular-nums">{fmtMoney(pay.month.commission)}</dd>
              <dt>Смены · {fmtHours(pay.month.shiftMinutes)}</dt><dd className="text-right tabular-nums">{fmtMoney(pay.month.shiftPay)}</dd>
              <dt>Бонусы за планы</dt><dd className="text-right tabular-nums">{fmtMoney(pay.month.weekBonuses + pay.month.monthEnd)}</dd>
              {payWeek && <><dt className="mt-2 border-t border-white/15 pt-2 font-medium text-white">К выплате за неделю</dt><dd className="mt-2 border-t border-white/15 pt-2 text-right font-semibold tabular-nums text-white">{fmtMoney(payWeek.total)}</dd></>}
            </dl>
            <p className="mt-3 text-xs text-white/60 group-hover:text-white">Смены и подробности →</p>
          </Link>
          {payWeek && <PlanCard title="План недели" period={fmtSpan(payWeek.from, payWeek.to)} s={payWeek} empty="План на эту неделю пока не задан" />}
          <PlanCard title="План месяца" period={monthName} s={pay.month} raise={{ bp: pay.month.raisedBp, baseBp: pay.current.commissionBp, size: pay.month.raiseSize }} empty="План на этот месяц пока не задан" />
        </div>
      )}

      {manages && (noTeacherGroups.length > 0 || overdueCards.length > 0 || overbooked.length > 0 || openTasks > 0) && (
        <div className="mb-6 grid gap-4 lg:grid-cols-2">
          {noTeacherGroups.length > 0 && (
            <Alert tone="amber" title={`Группы без преподавателя · ${noTeacherGroups.length}`}>
              {noTeacherGroups.map((g) => {
                const w = teacherWarning({ teacherId: null, firstLessonAt: g.firstLessonAt, lastLessonAt: g.lessons[0]?.endsAt }, now);
                return (
                  <li key={g.id} className="flex justify-between gap-2">
                    <Link href={`/dashboard/groups/${g.id}`} className="font-medium hover:underline">{g.name}</Link>
                    <span className={w?.level === "danger" ? "text-red-700" : ""}>{w?.text}</span>
                  </li>
                );
              })}
            </Alert>
          )}
          {overdueCards.length > 0 && (
            <Alert tone="amber" title={`Не сданы карточки посещаемости · ${overdueCards.length}`}>
              {overdueCards.slice(0, 8).map((l) => (
                <li key={l.id} className="flex justify-between gap-2">
                  <Link href={`/dashboard/lessons/${l.id}`} className="font-medium hover:underline">{fmtRange(l.startsAt, l.endsAt)}</Link>
                  <span className="truncate">{l.group?.name ?? l.attendances[0]?.student.name} · {l.teacher?.name ?? "без преподавателя"}</span>
                </li>
              ))}
              {overdueCards.length > 8 && <li className="text-xs">и ещё {overdueCards.length - 8}</li>}
            </Alert>
          )}
          {overbooked.length > 0 && (
            <Alert tone="red" title={`Переполненные группы · ${overbooked.length}`}>
              {overbooked.map((g) => (
                <li key={g.id} className="flex justify-between gap-2">
                  <Link href={`/dashboard/groups/${g.id}`} className="font-medium hover:underline">{g.name}</Link>
                  <span>{g._count.memberships} при {g.room.capacity} местах</span>
                </li>
              ))}
            </Alert>
          )}
          {openTasks > 0 && (
            <Alert tone="sky" title={`Открытых задач · ${openTasks}`}>
              <li><Link href="/dashboard/tasks" className="font-medium underline">Открыть доску задач →</Link></li>
            </Alert>
          )}
        </div>
      )}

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
                    {l.teacher?.name ?? "без преподавателя"}{l.room && ` · ${l.room.name}`}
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
                    <p className="text-xs text-gray-500">{fmtRange(t.startsAt, t.endsAt)} · {t.teacher?.name}</p>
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
                      <span className="text-xs text-gray-500">теория: {fmtHours(balances.get(s.id)!.theory.remaining)}</span>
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

function Alert({ tone, title, children }: { tone: "amber" | "red" | "sky"; title: string; children: React.ReactNode }) {
  const cls = tone === "red" ? "border-red-200 bg-red-50 text-red-900" : tone === "sky" ? "border-sky-200 bg-sky-50 text-sky-900" : "border-amber-200 bg-amber-50 text-amber-900";
  return (
    <section className={`rounded-2xl border p-4 ${cls}`}>
      <h2 className="mb-2 text-sm font-semibold">{title}</h2>
      <ul className="flex flex-col gap-1 text-sm">{children}</ul>
    </section>
  );
}

async function PersonalHome({ viewer }: { viewer: Viewer }) {
  const now = new Date();
  const isTeacher = viewer.role === "TEACHER";
  const where = isTeacher
    ? viewer.teacherId ? { teacherId: viewer.teacherId } : null
    : viewer.studentId ? { attendances: { some: { studentId: viewer.studentId } } } : null;

  const include = { branch: true, room: true, group: true, teacher: true, attendances: { include: { student: true } } } as const;
  const month = monthRange();
  const [upcoming, pending, work] = where
    ? await Promise.all([
        prisma.lesson.findMany({ where: { ...where, status: "SCHEDULED", endsAt: { gt: now } }, include, orderBy: { startsAt: "asc" }, take: 20 }),
        isTeacher
          ? prisma.lesson.findMany({ where: { ...where, status: "SCHEDULED", endsAt: { lte: now }, cardSubmittedAt: null, type: { not: "TRIAL" } }, include, orderBy: { startsAt: "asc" } })
          : Promise.resolve([]),
        isTeacher && viewer.teacherId ? workload(month.from, month.to, [viewer.teacherId]) : Promise.resolve(new Map()),
      ])
    : [[], [], new Map()];
  const w = viewer.teacherId ? work.get(viewer.teacherId) : undefined;

  const list = (items: typeof upcoming, link: boolean) => (
    <ul className="divide-y divide-gray-100 text-sm">
      {items.map((l) => (
        <li key={l.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
          {link ? (
            <Link href={`/dashboard/lessons/${l.id}`} className="font-medium hover:underline">{fmtRange(l.startsAt, l.endsAt)}</Link>
          ) : (
            <span className="font-medium">{fmtRange(l.startsAt, l.endsAt)}</span>
          )}
          <span className="flex items-center gap-2 text-gray-500">
            {l.group?.name ?? (isTeacher ? l.attendances[0]?.student.name : l.teacher?.name)} · {l.branch.name}{l.room && ` · ${l.room.name}`}
            <Badge tone={LESSON_TYPE_TONE[l.type]}>{LESSON_TYPE_LABEL[l.type]}</Badge>
          </span>
        </li>
      ))}
    </ul>
  );

  return (
    <>
      <PageHeader title="Дашборд" subtitle={`Здравствуйте, ${viewer.name}`} actions={isTeacher && <LinkButton href="/dashboard/schedule">Моё расписание</LinkButton>} />
      {!where ? (
        <Card><p className="text-sm text-gray-500">Ваш аккаунт ещё не привязан к профилю. Обратитесь к администратору.</p></Card>
      ) : (
        <div className="flex flex-col gap-6">
          {isTeacher && (
            <div className="grid gap-4 sm:grid-cols-3">
              <Stat label={`Проведено · ${month.label}`} value={w?.lessons ?? 0} hint="с сданной карточкой" />
              <Stat label="Часов" value={hours(w?.minutes ?? 0)} />
              <Stat label="Начислено" value={fmtMoney(w?.pay ?? 0)} />
            </div>
          )}
          {pending.length > 0 && (
            <Card title={`Отметьте посещаемость · ${pending.length}`}>
              <p className="mb-2 text-sm text-amber-800">Занятие оплачивается после того, как вы сдадите карточку.</p>
              {list(pending, true)}
            </Card>
          )}
          <Card title="Ближайшие занятия">
            {upcoming.length === 0 ? <p className="text-sm text-gray-400">Нет запланированных занятий</p> : list(upcoming, isTeacher)}
          </Card>
        </div>
      )}
    </>
  );
}
