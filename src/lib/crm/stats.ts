import { prisma } from "@/lib/prisma";
import { trialState } from "@/lib/lms/trial-rules";
import { inWorkHours, pct, summarize, type Wait } from "./stats-rules";

export { fmtWait } from "./stats-rules";

/** Everything the «Статистика» page shows, for deals, messages and trials since `from` (null = all time). */
export async function getStats(from: Date | null, now = new Date()) {
  const since = from ?? new Date(0);
  const [waits, users, leads, stages, trials] = await Promise.all([
    // A wait starts at an incoming message that follows our reply (or opens the chat) and ends at our next message.
    prisma.$queryRaw<Wait[]>`
      WITH m AS (
        SELECT "contactId", "out", "sentAt",
               LAG("out") OVER (PARTITION BY "contactId" ORDER BY "sentAt", "createdAt") AS prev_out
        FROM "Message"
        WHERE "isDeleted" = false AND ("out" = false OR "status" <> 'FAILED')
      )
      SELECT s."sentAt" AS asked, r."sentAt" AS answered, r."authorId" AS "authorId"
      FROM m s
      LEFT JOIN LATERAL (
        SELECT x."sentAt", x."authorId" FROM "Message" x
        WHERE x."contactId" = s."contactId" AND x."out" = true AND x."status" NOT IN ('FAILED', 'QUEUED') AND x."isDeleted" = false AND x."sentAt" > s."sentAt"
        ORDER BY x."sentAt" LIMIT 1
      ) r ON true
      WHERE s."out" = false AND (s.prev_out IS NULL OR s.prev_out = true) AND s."sentAt" >= ${since}`,
    prisma.user.findMany({ select: { id: true, name: true } }),
    prisma.lead.findMany({ where: { createdAt: { gte: since } }, select: { stageId: true, responsibleId: true, sales: { where: { cancelledAt: null }, select: { id: true }, take: 1 } } }),
    prisma.leadStage.findMany({ orderBy: { position: "asc" } }),
    prisma.lesson.findMany({
      where: { type: "TRIAL", startsAt: { gte: since, lt: now } },
      select: {
        status: true, startsAt: true, endsAt: true, cardSubmittedAt: true, noShowAt: true, teacherId: true,
        teacher: { select: { name: true } },
        rescheduledTo: { select: { id: true } },
        attendances: { select: { status: true, studentId: true, student: { select: { sales: { where: { cancelledAt: null }, select: { createdAt: true } } } } } },
      },
    }),
  ]);

  // --- answer time
  const userName = new Map(users.map((u) => [u.id, u.name ?? "Без имени"]));
  const byAuthor = new Map<string, Wait[]>();
  for (const w of waits) {
    if (!w.answered) continue;
    const k = w.authorId ?? "";
    byAuthor.set(k, [...(byAuthor.get(k) ?? []), w]);
  }
  const answer = {
    all: summarize(waits),
    work: summarize(waits.filter((w) => inWorkHours(w.asked))),
    /** Waiting right now for more than an hour. */
    stale: waits.filter((w) => !w.answered && now.getTime() - w.asked.getTime() > 3_600_000).length,
    people: [...byAuthor.entries()]
      .map(([id, list]) => ({ name: id ? (userName.get(id) ?? "Удалённый сотрудник") : "С телефона или из amoCRM", ...summarize(list) }))
      .sort((a, b) => b.answered - a.answered),
  };

  // --- deals → sale
  const kind = new Map(stages.map((s) => [s.id, s.kind]));
  const won = leads.filter((l) => kind.get(l.stageId) === "WON" || l.sales.length > 0).length;
  const lost = leads.filter((l) => kind.get(l.stageId) === "LOST" && l.sales.length === 0).length;
  const deals = {
    total: leads.length,
    won,
    lost,
    open: leads.length - won - lost,
    rate: pct(won, leads.length),
    closedRate: pct(won, won + lost),
    stages: stages.map((s) => ({ id: s.id, name: s.name, color: s.color, count: leads.filter((l) => l.stageId === s.id).length })),
    people: [...new Set(leads.map((l) => l.responsibleId ?? ""))]
      .map((id) => {
        const mine = leads.filter((l) => (l.responsibleId ?? "") === id);
        const w = mine.filter((l) => kind.get(l.stageId) === "WON" || l.sales.length > 0).length;
        return { name: id ? (userName.get(id) ?? "Удалённый сотрудник") : "Без ответственного", total: mine.length, won: w, rate: pct(w, mine.length) };
      })
      .sort((a, b) => b.total - a.total),
  };

  // --- trials: who came, and who of them bought afterwards
  const rows = trials.map((t) => {
    const a = t.attendances[0];
    const state = trialState({ ...t, attendance: a?.status ?? null }, now);
    // Bought on the day of the trial or later.
    const dayStart = t.startsAt.getTime() - 12 * 3_600_000;
    const bought = !!a?.student.sales.some((s) => s.createdAt.getTime() >= dayStart);
    return { state, bought, studentId: a?.studentId ?? null, teacherId: t.teacherId, teacherName: t.teacher?.name ?? "Без преподавателя", replaced: !!t.rescheduledTo };
  });
  const cameIds = new Set(rows.filter((r) => r.state === "DONE" && r.studentId).map((r) => r.studentId!));
  const boughtIds = new Set(rows.filter((r) => r.state === "DONE" && r.bought && r.studentId).map((r) => r.studentId!));
  const count = (s: string) => rows.filter((r) => r.state === s).length;
  const trial = {
    total: rows.length,
    came: count("DONE"),
    noShow: count("NO_SHOW"),
    cancelled: count("CANCELLED"),
    awaiting: count("AWAITING") + count("NOW"),
    rescheduled: rows.filter((r) => r.replaced).length,
    showRate: pct(count("DONE"), count("DONE") + count("NO_SHOW")),
    people: cameIds.size,
    bought: boughtIds.size,
    buyRate: pct(boughtIds.size, cameIds.size),
    teachers: [...new Set(rows.map((r) => r.teacherId ?? ""))]
      .map((id) => {
        const mine = rows.filter((r) => (r.teacherId ?? "") === id);
        const came = mine.filter((r) => r.state === "DONE");
        const b = came.filter((r) => r.bought).length;
        return { name: mine[0].teacherName, held: came.length, noShow: mine.filter((r) => r.state === "NO_SHOW").length, bought: b, rate: pct(b, came.length) };
      })
      .filter((t) => t.held + t.noShow > 0)
      .sort((a, b) => b.held - a.held),
  };

  return { answer, deals, trial };
}
