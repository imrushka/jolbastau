import Link from "next/link";
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { branchFilter, canSee, requireSection } from "@/lib/lms/access";
import { cancelReasonText, noShowReasonText, TRIAL_STATE_LABEL, trialState, type TrialState } from "@/lib/lms/trial-rules";
import { rescheduleCounts } from "@/lib/lms/trials";
import { addDays, fmtDateTime, fmtRange, localParts, parseLocal, todayLocal, WEEKDAY_SHORT } from "@/lib/lms/time";
import { DateInput, Select } from "../_ui/controls";
import { PageHeader, Stat, toOptions } from "../_ui/ui";
import { TrialPatch } from "../_ui/trial-bits";
import { BookButton, TrialRowActions, TrialTabs } from "./parts";

export const metadata = { title: "Пробные" };

const WHEN = [
  ["now", "Сегодня и впереди"],
  ["today", "Сегодня"],
  ["tomorrow", "Завтра"],
  ["week", "7 дней"],
  ["attention", "Требуют действия"],
  ["past", "Прошедшие"],
  ["all", "Все"],
] as const;
type When = (typeof WHEN)[number][0];
const STATES: TrialState[] = ["UPCOMING", "NOW", "PENDING", "DONE", "NO_SHOW", "CANCELLED"];
const LIMIT = 300;
const selectCls = "w-44 rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-sm outline-none focus:border-gray-900";

/** Every trial lesson — past, today's and coming — with the deal, the people and the history behind it. */
export default async function TrialsPage({ searchParams }: PageProps<"/dashboard/trials">) {
  const viewer = await requireSection("trials");
  const sp = await searchParams;
  const get = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string).trim() : "");
  const when: When = (WHEN.find(([k]) => k === get("when"))?.[0] ?? "now") as When;
  const scope = branchFilter(viewer);
  const now = new Date();
  const today = todayLocal(now);
  const dayStart = parseLocal(today, "00:00");
  const dayEnd = parseLocal(addDays(today, 1), "00:00");
  const day = /^\d{4}-\d{2}-\d{2}$/.test(get("day")) ? get("day") : "";

  const [branches, teachers, students] = await Promise.all([
    prisma.branch.findMany({ where: { online: false, autodrom: false, ...(scope.branchId ? { id: scope.branchId } : {}) }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    prisma.teacher.findMany({ where: { lessons: { some: { type: "TRIAL" } } }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    prisma.student.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
  ]);
  const branchId = scope.branchId ?? (branches.some((b) => b.id === get("branch")) ? get("branch") : "");
  const teacherId = teachers.some((t) => t.id === get("teacher")) ? get("teacher") : "";
  const stateFilter = STATES.find((s) => s === get("state")) ?? "";
  const q = get("q");

  const base: Prisma.LessonWhereInput = { type: "TRIAL", ...(branchId ? { branchId } : {}), ...(teacherId ? { teacherId } : {}) };
  if (q) {
    // Phones are compared by digits only, without the country prefix: «8 705…», «+7 705…» and «705…» are one number.
    const digits = q.replace(/\D/g, "").replace(/^[78](?=\d{10}$)/, "");
    const byPhone = digits.length >= 4
      ? await prisma.$queryRaw<{ id: string }[]>`
          SELECT s.id FROM "Student" s LEFT JOIN "Contact" c ON c."studentId" = s.id
          WHERE regexp_replace(coalesce(s.phone, ''), '[^0-9]', '', 'g') LIKE ${`%${digits}%`} OR regexp_replace(coalesce(c.phone, ''), '[^0-9]', '', 'g') LIKE ${`%${digits}%`}`
      : [];
    base.attendances = { some: { student: { OR: [{ name: { contains: q, mode: "insensitive" } }, { id: { in: byPhone.map((r) => r.id) } }] } } };
  }
  const range: Prisma.LessonWhereInput = day
    ? { startsAt: { gte: parseLocal(day, "00:00"), lt: parseLocal(addDays(day, 1), "00:00") } }
    : when === "today" ? { startsAt: { gte: dayStart, lt: dayEnd } }
    : when === "tomorrow" ? { startsAt: { gte: dayEnd, lt: parseLocal(addDays(today, 2), "00:00") } }
    : when === "week" ? { startsAt: { gte: dayStart, lt: parseLocal(addDays(today, 7), "00:00") } }
    : when === "now" ? { startsAt: { gte: dayStart } }
    : when === "past" ? { startsAt: { lt: dayStart } }
    : {};

  const [found, todayRows, aheadCount, recent, unmarked] = await Promise.all([
    prisma.lesson.findMany({
      where: { ...base, ...range },
      orderBy: { startsAt: when === "past" || when === "all" || when === "attention" ? "desc" : "asc" },
      take: LIMIT + 1,
      include: {
        branch: { select: { name: true } },
        teacher: { select: { id: true, name: true } },
        room: { select: { name: true } },
        createdBy: { select: { name: true } },
        lead: { select: { id: true, number: true } },
        rescheduledTo: { select: { id: true, startsAt: true } },
        rescheduledFrom: { select: { id: true, startsAt: true, endsAt: true } },
        changes: { orderBy: { createdAt: "asc" }, include: { author: { select: { name: true } } } },
        attendances: { select: { status: true, studentId: true, student: { select: { name: true, phone: true, sales: { where: { cancelledAt: null }, select: { id: true }, take: 1 } } } } },
      },
    }),
    prisma.lesson.findMany({ where: { type: "TRIAL", ...(scope.branchId ? { branchId: scope.branchId } : {}), startsAt: { gte: dayStart, lt: dayEnd } }, select: { status: true, startsAt: true, endsAt: true, cardSubmittedAt: true, noShowAt: true, attendances: { select: { status: true } } } }),
    prisma.lesson.count({ where: { type: "TRIAL", status: "SCHEDULED", ...(scope.branchId ? { branchId: scope.branchId } : {}), startsAt: { gt: now } } }),
    // Held in the last 30 days: who came, and who of them bought.
    prisma.lesson.findMany({
      where: { type: "TRIAL", status: "SCHEDULED", ...(scope.branchId ? { branchId: scope.branchId } : {}), endsAt: { lt: now, gte: new Date(now.getTime() - 30 * 86_400_000) } },
      select: { status: true, startsAt: true, endsAt: true, cardSubmittedAt: true, noShowAt: true, noShowReason: true, attendances: { select: { status: true, student: { select: { sales: { where: { cancelledAt: null }, select: { id: true }, take: 1 } } } } } },
    }),
    // Time passed, nobody has said how it ended.
    prisma.lesson.count({ where: { type: "TRIAL", status: "SCHEDULED", ...(scope.branchId ? { branchId: scope.branchId } : {}), endsAt: { lte: now }, cardSubmittedAt: null, noShowAt: null } }),
  ]);

  const counts = await rescheduleCounts(prisma, found);
  const st = (l: { status: string; startsAt: Date; endsAt: Date; cardSubmittedAt: Date | null; noShowAt: Date | null; attendances: { status: string }[] }) => trialState({ ...l, attendance: l.attendances[0]?.status ?? null }, now);
  let rows = found.slice(0, LIMIT).map((l) => ({ l, state: st(l) }));
  // «Требуют действия»: waiting for a mark, or missed or cancelled and not rescheduled yet.
  if (when === "attention" && !day) rows = rows.filter((r) => !r.l.rescheduledTo && (r.state === "PENDING" || r.state === "NO_SHOW" || (r.state === "CANCELLED" && !r.l.cancelReason?.startsWith("DEAL_CLOSED"))));
  if (stateFilter) rows = rows.filter((r) => r.state === stateFilter);

  const todayStates = todayRows.map(st);
  const todayLeft = todayStates.filter((s) => s === "UPCOMING" || s === "NOW").length;
  const came = recent.filter((l) => st(l) === "DONE");
  const noShows = recent.filter((l) => st(l) === "NO_SHOW");
  const missed = noShows.length;
  const warned = noShows.filter((l) => l.noShowReason === "WARNED").length;
  const bought = came.filter((l) => (l.attendances[0]?.student.sales.length ?? 0) > 0).length;

  const canEdit = true;
  const seeLeads = canSee(viewer, "leads");
  const seeTeachers = canSee(viewer, "teachers");
  const keep = { ...(branchId && !scope.branchId ? { branch: branchId } : {}), ...(teacherId ? { teacher: teacherId } : {}), ...(stateFilter ? { state: stateFilter } : {}), ...(q ? { q } : {}) };
  const href = (patch: Record<string, string>) => `/dashboard/trials?${new URLSearchParams({ ...keep, when, ...patch }).toString()}`;
  const hidden = (skip: string) => Object.entries({ ...keep, when, ...(day ? { day } : {}) }).filter(([k]) => k !== skip).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />);
  const dayOf = (d: Date) => localParts(d).date;

  return (
    <>
      <PageHeader title="Пробные" subtitle="Все пробные занятия: прошедшие, сегодняшние и будущие" actions={<BookButton students={students} studentId={students.some((s) => s.id === get("student")) ? get("student") : null} />} />
      <TrialTabs />

      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Сегодня" value={todayRows.filter((t) => t.status !== "CANCELLED").length} hint={todayLeft ? `ещё впереди: ${todayLeft}` : "на сегодня всё"} />
        <Stat label="Впереди" value={aheadCount} hint="записано и не отменено" />
        <Stat label="Пришли на пробный · 30 дн." value={came.length + missed ? `${Math.round((came.length / (came.length + missed)) * 100)}%` : "—"} hint={`пришли ${came.length}, не пришли ${missed}${warned ? ` (предупреждали заранее: ${warned})` : ""}`} />
        <Stat label="Купили после пробного · 30 дн." value={came.length ? `${Math.round((bought / came.length) * 100)}%` : "—"} hint={`${bought} из ${came.length} пришедших`} />
      </div>

      {unmarked > 0 && (
        <Link href="/dashboard/trials?when=attention&state=PENDING" className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-amber-50 px-4 py-2.5 text-sm text-amber-900 ring-1 ring-amber-300 hover:bg-amber-100">
          <span><b>Ждут отметки: {unmarked}.</b> Время пробного прошло — отметьте, был клиент или не пришёл. Без отметки сделка стоит на месте, а преподавателю проведённый урок не засчитан.</span>
          <span className="font-medium underline">Показать</span>
        </Link>
      )}

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="inline-flex flex-wrap rounded-xl bg-gray-100 p-1">
          {WHEN.map(([k, label]) => (
            <Link key={k} href={href({ when: k })} className={`rounded-lg px-3 py-1 text-sm font-medium ${!day && when === k ? "bg-white text-gray-900 shadow-sm" : "text-gray-600 hover:text-gray-900"}`}>{label}</Link>
          ))}
        </div>
        <form method="get" action="/dashboard/trials" className="flex items-center gap-1">
          {hidden("day")}
          <DateInput name="day" defaultValue={day} autoSubmit aria-label="Один день" placeholder="Один день" className="w-40 rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-sm outline-none focus:border-gray-900" />
        </form>
      </div>
      <form method="get" action="/dashboard/trials" className="mb-4 flex flex-wrap items-center gap-2">
        <input type="hidden" name="when" value={when} />
        {day && <input type="hidden" name="day" value={day} />}
        {!scope.branchId && branches.length > 1 && <Select name="branch" defaultValue={branchId} autoSubmit className={selectCls} aria-label="Филиал" options={[{ value: "", label: "Все филиалы" }, ...toOptions(branches)]} />}
        <Select name="teacher" defaultValue={teacherId} autoSubmit className={selectCls} aria-label="Преподаватель" options={[{ value: "", label: "Все преподаватели" }, ...toOptions(teachers)]} />
        <Select name="state" defaultValue={stateFilter} autoSubmit search={false} className={selectCls} aria-label="Статус" options={[{ value: "", label: "Любой статус" }, ...STATES.map((s) => ({ value: s, label: TRIAL_STATE_LABEL[s] }))]} />
        <input name="q" defaultValue={q} placeholder="Имя или телефон" className="w-52 rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-sm outline-none focus:border-gray-900" />
        <button type="submit" className="rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-sm font-medium hover:bg-gray-50">Найти</button>
        {(branchId && !scope.branchId) || teacherId || stateFilter || q || day ? <Link href={`/dashboard/trials?when=${when}`} className="text-sm text-gray-500 underline">Сбросить</Link> : null}
      </form>

      <div className="overflow-x-auto rounded-2xl border border-gray-200 bg-white">
        <table className="w-full text-left text-sm max-xl:block">
          <thead className="border-b border-gray-200 bg-gray-50 text-xs uppercase tracking-wide text-gray-500 max-xl:hidden">
            <tr>{["Когда", "Клиент", "Преподаватель", "Где", "Статус", "Итог", ""].map((h, i) => <th key={i} className="whitespace-nowrap px-4 py-2.5 font-medium">{h}</th>)}</tr>
          </thead>
          <tbody className="divide-y divide-gray-100 max-xl:block">
            {rows.length === 0 && <tr className="max-xl:block"><td colSpan={7} className="px-4 py-10 text-center text-gray-400 max-xl:block">Пробных по этим условиям нет</td></tr>}
            {rows.map(({ l, state }) => {
              const a = l.attendances[0];
              const isToday = dayOf(l.startsAt) === today;
              const boughtIt = (a?.student.sales.length ?? 0) > 0;
              const n = counts.get(l.id) ?? 0;
              const parts = localParts(l.startsAt);
              const dim = state === "CANCELLED" || !!l.rescheduledTo;
              return (
                <tr key={l.id} className={`align-top max-xl:grid max-xl:grid-cols-[minmax(0,1fr)_auto] max-xl:border-l-4 max-xl:py-2 ${isToday ? "bg-amber-50/70 max-xl:border-amber-400" : "max-xl:border-transparent"} ${dim ? "text-gray-500" : ""}`}>
                  <td className={`whitespace-nowrap px-4 py-3 max-xl:col-start-1 max-xl:row-start-1 max-xl:border-l-0 max-xl:py-1 ${isToday ? "border-l-4 border-amber-400" : "border-l-4 border-transparent"}`}>
                    <Link href={`/dashboard/lessons/${l.id}`} className={`font-semibold hover:underline [@media(pointer:coarse)]:inline-block [@media(pointer:coarse)]:py-1 ${dim ? "" : "text-gray-900"}`}>{parts.time}–{localParts(l.endsAt).time}</Link>
                    <p className="text-xs">{isToday ? <span className="font-semibold text-amber-700">сегодня</span> : `${WEEKDAY_SHORT[parts.weekday - 1]}, ${fmtDateTime(l.startsAt).split(",")[0]}`}</p>
                  </td>
                  <td className="px-4 py-3 max-xl:col-start-1 max-xl:row-start-2 max-xl:py-1">
                    {a ? <Link href={`/dashboard/students/${a.studentId}`} className={`font-medium hover:underline [@media(pointer:coarse)]:inline-block [@media(pointer:coarse)]:py-1 ${dim ? "" : "text-gray-900"}`}>{a.student.name}</Link> : "—"}
                    {a?.student.phone && <p className="whitespace-nowrap text-xs text-gray-400">{a.student.phone}</p>}
                    <p className="mt-0.5 flex flex-wrap gap-x-3 text-xs [@media(pointer:coarse)]:*:py-1.5">
                      {l.lead && (seeLeads ? <Link href={`/dashboard/leads?lead=${l.lead.id}`} className="text-sky-700 underline">чат и сделка #{l.lead.number}</Link> : <span className="text-gray-400">сделка #{l.lead.number}</span>)}
                      {a && <Link href={`/dashboard/students/${a.studentId}/history`} className="text-gray-500 underline">история клиента</Link>}
                    </p>
                  </td>
                  <td className="px-4 py-3 max-xl:col-start-1 max-xl:row-start-3 max-xl:py-0.5">
                    {l.teacher ? (seeTeachers ? <Link href={`/dashboard/teachers/${l.teacher.id}`} className="hover:underline [@media(pointer:coarse)]:inline-block [@media(pointer:coarse)]:py-1">{l.teacher.name}</Link> : l.teacher.name) : "—"}
                  </td>
                  <td className="px-4 py-3 max-xl:col-start-1 max-xl:row-start-4 max-xl:py-0.5">{l.branch.name}<span className="text-xs text-gray-400 max-xl:before:content-['_·_'] xl:block">{l.room?.name ?? "—"}</span></td>
                  <td className="px-4 py-3 max-xl:col-start-2 max-xl:row-span-3 max-xl:row-start-1 max-xl:max-w-60 max-xl:py-1">
                    <TrialPatch state={state} reschedules={n} />
                    {state === "CANCELLED" && l.cancelReason && <p className="mt-0.5 text-xs">{cancelReasonText(l.cancelReason)}</p>}
                    {state === "NO_SHOW" && l.noShowReason && <p className={`mt-0.5 text-xs ${l.noShowReason === "WARNED" ? "font-medium text-amber-800" : ""}`}>{noShowReasonText(l.noShowReason)}</p>}
                    {l.rescheduledTo && <p className="mt-0.5 text-xs">перенесён на {fmtDateTime(l.rescheduledTo.startsAt)}</p>}
                    {l.rescheduledFrom && <p className="mt-0.5 text-xs">вместо {fmtDateTime(l.rescheduledFrom.startsAt)}</p>}
                    <details className="mt-1 text-xs">
                      <summary className="cursor-pointer text-gray-400 hover:text-gray-700">История: {l.changes.length || 1}</summary>
                      <ul className="mt-1 flex flex-col gap-1">
                        {l.changes.length === 0 && <li>Записан {fmtDateTime(l.createdAt)}{l.createdBy?.name && ` · ${l.createdBy.name}`}</li>}
                        {l.changes.map((c) => (
                          <li key={c.id}>{c.summary}<span className="text-gray-400"> · {fmtDateTime(c.createdAt)}{c.author?.name && ` · ${c.author.name}`}</span></li>
                        ))}
                      </ul>
                    </details>
                  </td>
                  <td className="px-4 py-3 max-xl:col-start-2 max-xl:row-start-4 max-xl:py-0.5">
                    {boughtIt ? <span className="inline-flex rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-800">купил</span>
                      : (state === "DONE" || state === "PENDING" || state === "NOW") && a ? <Link href={`/dashboard/sales/new?student=${a.studentId}${l.lead ? `&lead=${l.lead.id}` : ""}`} className="text-xs font-medium text-gray-900 underline">Оформить продажу</Link>
                      : <span className="text-xs text-gray-300 max-xl:hidden">—</span>}
                  </td>
                  <td className="px-4 py-3 max-xl:col-span-2 max-xl:row-start-5 max-xl:py-1.5">
                    <TrialRowActions id={l.id} state={state} name={a?.student.name ?? "клиент"} was={`${fmtRange(l.startsAt, l.endsAt)}${l.teacher ? ` · ${l.teacher.name}` : ""}`} branchId={l.branchId} replaced={!!l.rescheduledTo || !!l.cancelReason?.startsWith("DEAL_CLOSED")} canEdit={canEdit} noReason={state === "NO_SHOW" && !l.noShowReason} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {found.length > LIMIT && <p className="mt-2 text-xs text-gray-500">Показаны первые {LIMIT}. Уточните период или фильтры.</p>}
    </>
  );
}
