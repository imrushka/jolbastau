// Group matching against the database: the groups a client can be offered, the pool of wishes,
// what the deal card shows, and the patch that says where a person stands with their group.
import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma/client";
import { UserError } from "./errors";
import {
  bestCluster, CLUSTER_LABEL, clusters, clusterState, clusterText, daysText, fits, hhmm, LANG_LABEL, LESSON_MIN, nudge, PATTERNS, poolNudges, studyState, wishError, wishText,
  type Cluster, type ClusterState, type DayPattern, type GroupSlot, type Lang, type PoolWish, type StudyState, type WishLang,
} from "./group-match";
import { orderState } from "./pricing";
import type { Db } from "./queries";
import { fmtDate, localParts, minutesBetween } from "./time";

/* ------------------------------------------------------------------ groups on offer */

export interface GroupOffer extends GroupSlot {
  id: string;
  name: string;
  branchId: string;
  branchName: string;
  firstLessonAt: Date;
  started: boolean;
  /** The number of the next lesson, and how many there are. */
  nextNo: number;
  lessonCount: number;
  seatsLeft: number;
}

/** Groups that still have lessons ahead, as matching sees them: the days and hours of what is left. */
export async function groupOffers(db: Db, where: Prisma.GroupWhereInput, now = new Date()): Promise<GroupOffer[]> {
  const groups = await db.group.findMany({
    where,
    select: {
      id: true, name: true, branchId: true, language: true, firstLessonAt: true,
      branch: { select: { name: true } }, room: { select: { capacity: true } },
      _count: { select: { memberships: { where: { leftAt: null } } } },
      lessons: { where: { status: "SCHEDULED" }, select: { startsAt: true, endsAt: true }, orderBy: { startsAt: "asc" } },
    },
    orderBy: { firstLessonAt: "asc" },
  });
  const out: GroupOffer[] = [];
  for (const g of groups) {
    const ahead = g.lessons.filter((l) => l.startsAt > now);
    if (ahead.length === 0) continue;
    const parts = ahead.map((l) => ({ p: localParts(l.startsAt), len: minutesBetween(l.startsAt, l.endsAt) }));
    out.push({
      id: g.id, name: g.name, branchId: g.branchId, branchName: g.branch.name, lang: g.language as Lang | null,
      weekdays: [...new Set(parts.map((x) => x.p.weekday))].sort(),
      startMin: Math.min(...parts.map((x) => x.p.minutes)),
      endMin: Math.max(...parts.map((x) => x.p.minutes + x.len)),
      firstLessonAt: g.firstLessonAt, started: g.lessons[0].startsAt <= now,
      nextNo: g.lessons.length - ahead.length + 1, lessonCount: g.lessons.length,
      seatsLeft: g.room.capacity - g._count.memberships,
    });
  }
  return out;
}

export function offerText(g: GroupOffer): string {
  return `${daysText(g.weekdays)} ${hhmm(g.startMin)}–${hhmm(g.endMin)}, ${g.lang ? LANG_LABEL[g.lang] : "язык не указан"}`;
}
export function offerWhen(g: GroupOffer): string {
  return `${g.started ? `идёт, впереди занятие ${g.nextNo} из ${g.lessonCount}` : `старт ${fmtDate(g.firstLessonAt)}`} · свободно мест: ${g.seatsLeft}`;
}

/**
 * How long a lesson of a group that does not exist yet is taken to be: as long as in the branch's latest group
 * (schools run their course in one rhythm), else the usual two hours.
 */
export async function lessonMinOf(db: Db, branchId: string): Promise<number> {
  const last = await db.group.findFirst({ where: { branchId }, orderBy: { createdAt: "desc" }, select: { durationMin: true } });
  return last && last.durationMin >= 30 && last.durationMin <= 240 ? last.durationMin : LESSON_MIN;
}

/* ------------------------------------------------------------------ the pool of wishes */

const wishLead = {
  select: {
    id: true, number: true, name: true, responsibleId: true, studentId: true,
    responsible: { select: { name: true, email: true } },
    stage: { select: { name: true } },
    contact: { select: { name: true, phone: true, studentId: true } },
    student: { select: { name: true } },
    sales: { where: { cancelledAt: null, theoryFormat: "OFFLINE" as const }, select: { amount: true, cancelledAt: true, payments: { select: { amount: true, cancelledAt: true } } } },
  },
} satisfies Prisma.LeadDefaultArgs;

export interface PoolPerson extends PoolWish {
  leadId: string;
  leadNumber: number;
  name: string;
  phone: string | null;
  stageName: string;
  responsibleId: string | null;
  responsibleName: string | null;
  branchId: string;
  note: string | null;
  since: Date;
  askedAt: Date | null;
}

/**
 * Open wishes: not withdrawn, the person has no seat yet, the deal is not lost.
 * `paid`: there is money on an order with offline theory on that deal — only such people open a group.
 */
export async function openWishes(db: Db, where: { branchId?: string } = {}): Promise<PoolPerson[]> {
  const rows = await db.groupWish.findMany({
    where: { closedAt: null, ...where, lead: { stage: { kind: { not: "LOST" } } } },
    include: { lead: wishLead },
    orderBy: { createdAt: "asc" },
  });
  return rows.map((w) => ({
    id: w.id, leadId: w.leadId, leadNumber: w.lead.number, branchId: w.branchId,
    name: w.lead.studentId && w.lead.studentId !== w.lead.contact.studentId ? (w.lead.student?.name ?? w.lead.name) : w.lead.contact.name,
    phone: w.lead.contact.phone, stageName: w.lead.stage.name,
    responsibleId: w.lead.responsibleId, responsibleName: w.lead.responsible ? (w.lead.responsible.name ?? w.lead.responsible.email) : null,
    days: w.days as DayPattern[], fromMin: w.fromMin, toMin: w.toMin, lang: w.lang as WishLang,
    paid: w.lead.sales.some((s) => orderState(s).paid > 0),
    note: w.note, since: w.createdAt, askedAt: w.askedAt,
  }));
}

export function poolLine(c: { paid: number; total: number }, min: number): string {
  const unpaid = c.total - c.paid;
  const who = unpaid === 0 ? `${c.total} с предоплатой` : c.paid === 0 ? `${c.total} без предоплаты` : `${c.paid} с предоплатой + ${unpaid} без`;
  return `${who} — ${CLUSTER_LABEL[clusterState(c, min)]}`;
}

/* ------------------------------------------------------------------ the deal card */

export interface WishDTO { branchId: string; days: DayPattern[]; fromMin: number; toMin: number; lang: WishLang; note: string | null }

export interface GroupBoxDTO {
  /** False: the deal is about something without groups (autodrom, online) — the card shows nothing. */
  applicable: boolean;
  state: StudyState | null;
  /** Money is in on an offline theory course: a seat can be taken and the wish counts toward opening a group. */
  paid: boolean;
  /** The viewer may open group pages (set by the API). */
  groupLink?: boolean;
  /** The group the person sits in. */
  current: { id: string; name: string; text: string; when: string } | null;
  /** The saved wish. */
  wish: WishDTO | null;
  /** The saved wish in words. */
  wishText: string | null;
  branches: { id: string; name: string; min: number }[];
  /** For the wish asked about (the saved one, or the one being typed): what suits and what almost suits. */
  match: {
    groups: { id: string; name: string; text: string; when: string }[];
    tips: { text: string; then: string; groupId: string }[];
    /** Together with the people already waiting. */
    pool: { text: string; state: ClusterState; where: string } | null;
    poolTips: { text: string; then: string }[];
  } | null;
}

const parseWish = (w: { branchId: string; days: string[]; fromMin: number; toMin: number; lang: string; note?: string | null }): WishDTO =>
  ({ branchId: w.branchId, days: w.days as DayPattern[], fromMin: w.fromMin, toMin: w.toMin, lang: w.lang as WishLang, note: w.note ?? null });

/** What the «Группа» box of a deal shows. `draft` is a wish being typed: the match is counted for it without saving. */
export async function groupBox(leadId: string, draft?: WishDTO | null, now = new Date()): Promise<GroupBoxDTO | null> {
  const lead = await prisma.lead.findUnique({
    where: { id: leadId },
    select: {
      id: true, studentId: true, contact: { select: { studentId: true } }, groupWish: true,
      sales: { where: { cancelledAt: null }, select: { theoryFormat: true, amount: true, cancelledAt: true, payments: { select: { amount: true, cancelledAt: true } } } },
    },
  });
  if (!lead) return null;
  const studentId = lead.studentId ?? lead.contact.studentId;
  const course = lead.sales.filter((s) => s.theoryFormat === "OFFLINE");
  const saved = lead.groupWish && !lead.groupWish.closedAt ? parseWish(lead.groupWish) : null;
  // An order without offline theory (autodrom hours, the online course) has nothing to do with groups.
  const applicable = course.length > 0 || lead.sales.length === 0 || !!saved;
  const paid = course.some((s) => orderState(s).paid > 0);

  const [memberships, branches] = await Promise.all([
    studentId ? prisma.groupMembership.findMany({ where: { studentId }, select: { leftAt: true, groupId: true } }) : [],
    prisma.branch.findMany({ where: { online: false, autodrom: false }, select: { id: true, name: true, groupMin: true }, orderBy: { name: "asc" } }),
  ]);
  const active = memberships.find((m) => !m.leftAt);
  const group = active ? await prisma.group.findUnique({
    where: { id: active.groupId },
    select: { id: true, name: true, weekdays: true, firstLessonAt: true, language: true, lessons: { where: { status: "SCHEDULED" }, select: { startsAt: true, endsAt: true }, orderBy: { startsAt: "asc" } } },
  }) : null;
  const last = group?.lessons.at(-1)?.endsAt ?? null;
  const state = studyState({ hasOrder: course.length > 0, hasWish: !!saved, group: group ? { firstLessonAt: group.firstLessonAt, lastLessonEnd: last } : null, leftBefore: memberships.some((m) => m.leftAt) }, now);
  const done = group ? group.lessons.filter((l) => l.startsAt <= now).length : 0;
  const [ahead] = group ? await groupOffers(prisma, { id: group.id }, now) : [];

  const box: GroupBoxDTO = {
    applicable, state, paid,
    current: group && course.length > 0 ? {
      id: group.id, name: group.name,
      text: ahead ? offerText(ahead) : `${daysText(group.weekdays)} с ${hhmm(localParts(group.firstLessonAt).minutes)}, ${group.language ? LANG_LABEL[group.language] : "язык не указан"}`,
      when: now < group.firstLessonAt ? `старт ${fmtDate(group.firstLessonAt)}` : last && now >= last ? "курс пройден" : `идёт, проведено занятий: ${done} из ${group.lessons.length}`,
    } : null,
    wish: saved, wishText: saved ? wishText(saved) : null,
    branches: branches.map((b) => ({ id: b.id, name: b.name, min: b.groupMin })),
    match: null,
  };

  const asked = draft ?? saved;
  if (!asked || !applicable || (group && course.length > 0 && state !== null)) return box;
  const branch = branches.find((b) => b.id === asked.branchId);
  if (!branch) return box;

  const offers = (await groupOffers(prisma, { branchId: branch.id }, now)).filter((g) => g.seatsLeft > 0);
  const suiting = offers.filter((g) => fits(asked, g));
  const near = offers
    .filter((g) => !fits(asked, g))
    .map((g) => ({ g, n: nudge(asked, g) }))
    .filter((x): x is { g: GroupOffer; n: { text: string; cost: number } } => !!x.n)
    // A group that has not started is the better offer; then the smaller concession.
    .sort((a, b) => Number(a.g.started) - Number(b.g.started) || a.n.cost - b.n.cost)
    .slice(0, 3);

  const others = (await openWishes(prisma, { branchId: branch.id })).filter((w) => w.leadId !== leadId);
  const me: PoolWish = { id: "me", paid, days: asked.days, fromMin: asked.fromMin, toMin: asked.toMin, lang: asked.lang };
  const lessonMin = await lessonMinOf(prisma, branch.id);
  const best = bestCluster("me", [...others, me], lessonMin);
  const withOthers = (c: Cluster) => poolLine(c, branch.groupMin);

  box.match = {
    groups: suiting.map((g) => ({ id: g.id, name: g.name, text: offerText(g), when: offerWhen(g) })),
    tips: near.map(({ g, n }) => ({ text: n.text, then: `«${g.name}»: ${offerText(g)} · ${offerWhen(g)}`, groupId: g.id })),
    pool: best && best.total > 1 ? { text: `Вместе с ожидающими: ${withOthers(best)}`, state: clusterState(best, branch.groupMin), where: clusterText(best) } : null,
    poolTips: poolNudges(me, others, lessonMin).slice(0, 3).map((t) => ({ text: t.text, then: `${clusterText(t.cluster)}: ${withOthers(t.cluster)}` })),
  };
  return box;
}

/** Saves (or changes, or re-opens) the wish of a deal and writes it into the deal's history. */
export async function saveWish(tx: Db, o: { leadId: string; wish: WishDTO; authorId: string }): Promise<void> {
  const error = wishError(o.wish);
  if (error) throw new UserError(error);
  const branch = await tx.branch.findUnique({ where: { id: o.wish.branchId }, select: { id: true, online: true, autodrom: true } });
  if (!branch || branch.online || branch.autodrom) throw new UserError("Группы есть только в филиалах с очной теорией");
  const lead = await tx.lead.findUnique({ where: { id: o.leadId }, select: { id: true, groupWish: true, stage: { select: { kind: true } } } });
  if (!lead) throw new UserError("Сделка не найдена");
  if (lead.stage.kind === "LOST") throw new UserError("Сделка закрыта как нереализованная — пожелания по группе ей не нужны");
  const data = { branchId: branch.id, days: o.wish.days, fromMin: o.wish.fromMin, toMin: o.wish.toMin, lang: o.wish.lang, note: o.wish.note?.trim() || null };
  const was = lead.groupWish && !lead.groupWish.closedAt ? wishText(parseWish(lead.groupWish)) : null;
  // A changed wish may gather a different group: the «нужна предоплата» question can be asked again.
  await tx.groupWish.upsert({
    where: { leadId: lead.id },
    create: { leadId: lead.id, authorId: o.authorId, ...data },
    update: { ...data, authorId: o.authorId, closedAt: null, closeReason: null, askedAt: null },
  });
  const now = wishText(o.wish);
  if (was !== now) await tx.leadEvent.create({ data: { leadId: lead.id, kind: "FIELD", authorId: o.authorId, text: was ? `Пожелания по группе: ${was} → ${now}` : `Ищет группу: ${now}` } });
}

/** The client no longer waits for a group. */
export async function dropWish(tx: Db, o: { leadId: string; authorId: string }): Promise<void> {
  const done = await tx.groupWish.updateMany({ where: { leadId: o.leadId, closedAt: null }, data: { closedAt: new Date(), closeReason: "WITHDRAWN" } });
  if (done.count) await tx.leadEvent.create({ data: { leadId: o.leadId, kind: "FIELD", authorId: o.authorId, text: "Пожелания по группе сняты" } });
}

/* ------------------------------------------------------------------ the patch on deal cards */

/** Where the person of each deal stands with their theory group — one round of queries for a page of cards. */
export async function studyOf(leadIds: string[], now = new Date()): Promise<Map<string, { state: StudyState; text: string | null }>> {
  const out = new Map<string, { state: StudyState; text: string | null }>();
  if (leadIds.length === 0) return out;
  const [sales, wishes] = await Promise.all([
    prisma.sale.findMany({ where: { leadId: { in: leadIds }, cancelledAt: null, theoryFormat: "OFFLINE" }, select: { leadId: true, studentId: true } }),
    prisma.groupWish.findMany({ where: { leadId: { in: leadIds }, closedAt: null }, select: { leadId: true, days: true, fromMin: true, toMin: true, lang: true, branchId: true } }),
  ]);
  const studentOf = new Map(sales.map((s) => [s.leadId!, s.studentId]));
  const studentIds = [...new Set(studentOf.values())];
  const memberships = studentIds.length
    ? await prisma.groupMembership.findMany({
        where: { studentId: { in: studentIds } },
        select: { studentId: true, leftAt: true, group: { select: { name: true, firstLessonAt: true, lessons: { where: { status: "SCHEDULED" }, select: { endsAt: true }, orderBy: { startsAt: "desc" }, take: 1 } } } },
      })
    : [];
  const wishOf = new Map(wishes.map((w) => [w.leadId, w]));
  for (const id of leadIds) {
    const studentId = studentOf.get(id);
    const mine = studentId ? memberships.filter((m) => m.studentId === studentId) : [];
    const active = mine.find((m) => !m.leftAt);
    const wish = wishOf.get(id);
    const state = studyState({
      hasOrder: !!studentId, hasWish: !!wish,
      group: active ? { firstLessonAt: active.group.firstLessonAt, lastLessonEnd: active.group.lessons[0]?.endsAt ?? null } : null,
      leftBefore: mine.some((m) => m.leftAt),
    }, now);
    if (!state) continue;
    const text = active && (state === "WAITING" || state === "STUDYING")
      ? `${active.group.name}${state === "WAITING" ? `, старт ${fmtDate(active.group.firstLessonAt)}` : ""}`
      : wish ? `${wish.days.map((d) => PATTERNS[d as DayPattern]?.label ?? d).join(" / ")} ${hhmm(wish.fromMin)}–${hhmm(wish.toMin)}` : null;
    out.set(id, { state, text });
  }
  return out;
}

/* ------------------------------------------------------------------ the «Набор» page */

export interface PoolView {
  branch: { id: string; name: string; min: number; lessonMin: number };
  people: PoolPerson[];
  clusters: (Cluster & { state: ClusterState; text: string; line: string; people: PoolPerson[] })[];
  /** Paid for an offline course, sit in no group and have told us nothing about the time that suits them. */
  silent: { leadId: string | null; leadNumber: number | null; studentId: string; name: string; phone: string | null; paused: boolean }[];
}

export async function poolView(branchId: string): Promise<PoolView | null> {
  const branch = await prisma.branch.findUnique({ where: { id: branchId }, select: { id: true, name: true, groupMin: true, online: true, autodrom: true } });
  if (!branch || branch.online || branch.autodrom) return null;
  const people = await openWishes(prisma, { branchId });
  const byId = new Map(people.map((p) => [p.id, p]));
  const lessonMin = await lessonMinOf(prisma, branchId);
  const found = clusters(people, lessonMin).filter((c) => c.total > 1);
  const waiting = await prisma.sale.findMany({
    where: { branchId, cancelledAt: null, theoryFormat: "OFFLINE", student: { memberships: { none: { leftAt: null } } } },
    select: {
      amount: true, cancelledAt: true, payments: { select: { amount: true, cancelledAt: true } },
      student: { select: { id: true, name: true, phone: true, memberships: { select: { id: true }, take: 1 } } },
      lead: { select: { id: true, number: true, groupWish: { select: { closedAt: true } }, stage: { select: { kind: true } } } },
    },
    orderBy: { createdAt: "asc" },
  });
  const seen = new Set<string>();
  const silent = waiting
    .filter((s) => orderState(s).paid > 0 && s.lead?.stage.kind !== "LOST" && !(s.lead?.groupWish && !s.lead.groupWish.closedAt))
    .filter((s) => (seen.has(s.student.id) ? false : (seen.add(s.student.id), true)))
    .map((s) => ({ leadId: s.lead?.id ?? null, leadNumber: s.lead?.number ?? null, studentId: s.student.id, name: s.student.name, phone: s.student.phone, paused: s.student.memberships.length > 0 }));
  return {
    branch: { id: branch.id, name: branch.name, min: branch.groupMin, lessonMin },
    people,
    clusters: found.map((c) => ({ ...c, state: clusterState(c, branch.groupMin), text: clusterText(c), line: poolLine(c, branch.groupMin), people: c.ids.map((id) => byId.get(id)!) })),
    silent,
  };
}
