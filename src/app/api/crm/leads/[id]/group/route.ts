import { prisma } from "@/lib/prisma";
import { UserError } from "@/lib/lms/errors";
import { AccessError, canManageBranch, canSee } from "@/lib/lms/access";
import { body, route } from "@/lib/crm/api";
import { emit } from "@/lib/crm/bus";
import { scheduleTx } from "@/lib/lms/booking";
import { placeInGroup } from "@/lib/lms/group-place";
import { dropWish, groupBox, saveWish, type WishDTO } from "@/lib/lms/group-pool";
import type { DayPattern, WishLang } from "@/lib/lms/group-match";

type P = { id: string };
/** How long a seat just taken can be given back with «Отменить». */
const UNDO_MS = 2 * 60_000;

/**
 * The «Группа» box of a deal: where the person stands, their wish, and what suits it.
 * With `days`, `from`, `to`, `lang` and `branch` in the query the match is counted for that wish
 * without saving it — the manager sees the answer while the client is still talking.
 */
export const GET = route<P>(async (req, viewer, { id }) => {
  const q = new URL(req.url).searchParams;
  const draft: WishDTO | null = q.get("branch")
    ? { branchId: q.get("branch")!, days: (q.get("days") ?? "").split(",").filter(Boolean) as DayPattern[], fromMin: Number(q.get("from")), toMin: Number(q.get("to")), lang: (q.get("lang") ?? "ANY") as WishLang, note: null }
    : null;
  const box = await groupBox(id, draft);
  return box ? { ...box, groupLink: canSee(viewer, "groups") } : Response.json({ error: "Сделка не найдена" }, { status: 404 });
});

/** `save` keeps the wish, `drop` withdraws it, `place` seats the person in a group, `unplace` takes that seat back at once. */
export const POST = route<P>(async (req, viewer, { id }) => {
  const b = await body<{ op?: string; wish?: WishDTO; groupId?: string }>(req);
  let message: string | null = null;
  if (b.op === "save") {
    if (!b.wish) throw new UserError("Нет пожеланий");
    const wish = { ...b.wish, fromMin: Number(b.wish.fromMin), toMin: Number(b.wish.toMin), days: [...new Set(b.wish.days ?? [])], note: b.wish.note ? String(b.wish.note).slice(0, 300) : null };
    await prisma.$transaction((tx) => saveWish(tx, { leadId: id, wish, authorId: viewer.id }));
  } else if (b.op === "drop") {
    await prisma.$transaction((tx) => dropWish(tx, { leadId: id, authorId: viewer.id }));
  } else if (b.op === "place") {
    const lead = await prisma.lead.findUnique({ where: { id }, select: { studentId: true, contact: { select: { studentId: true } } } });
    const studentId = lead?.studentId ?? lead?.contact.studentId;
    const group = b.groupId ? await prisma.group.findUnique({ where: { id: b.groupId }, select: { id: true, branchId: true } }) : null;
    if (!lead || !group) throw new UserError("Группа не найдена");
    if (!studentId) throw new UserError("Место в группе занимается после предоплаты. Сначала оформите продажу и примите предоплату.");
    if (viewer.role === "BRANCH_MANAGER" && !canManageBranch(viewer, group.branchId)) throw new AccessError("Это группа другого филиала");
    // A seller seats a client who has paid something and sits nowhere; moving between groups stays with the branch.
    const placed = await scheduleTx((tx) => placeInGroup(tx, { groupId: group.id, studentId, authorId: viewer.id, mayMove: null, needPrepaid: true }));
    for (const leadId of placed.leadIds) if (leadId !== id) emit({ kind: "lead", leadId });
    message = placed.message;
  } else if (b.op === "unplace") {
    // «Отменить» on the toast: a seat taken by mistake a moment ago is given back as if it never was.
    const lead = await prisma.lead.findUnique({ where: { id }, select: { studentId: true, contact: { select: { studentId: true } } } });
    const studentId = lead?.studentId ?? lead?.contact.studentId;
    if (!studentId || !b.groupId) throw new UserError("Группа не найдена");
    await scheduleTx(async (tx) => {
      const m = await tx.groupMembership.findFirst({ where: { groupId: b.groupId, studentId, leftAt: null, joinedAt: { gte: new Date(Date.now() - UNDO_MS) } }, include: { group: { select: { name: true } } } });
      if (!m) throw new UserError("Отменить можно только что сделанную запись. Дальше студента из группы убирает менеджер филиала — на странице группы.");
      await tx.attendance.deleteMany({ where: { studentId, lesson: { groupId: m.groupId, startsAt: { gt: new Date() } } } });
      await tx.groupMembership.delete({ where: { id: m.id } });
      await tx.groupWish.updateMany({ where: { leadId: id, closeReason: "PLACED", closedAt: { gte: new Date(m.joinedAt.getTime() - 5000) } }, data: { closedAt: null, closeReason: null } });
      await tx.leadEvent.create({ data: { leadId: id, kind: "FIELD", authorId: viewer.id, text: `Запись в «${m.group.name}» отменена` } });
    });
  } else {
    throw new UserError("Неверный запрос");
  }
  emit({ kind: "lead", leadId: id });
  const box = await groupBox(id);
  return { message, box: box && { ...box, groupLink: canSee(viewer, "groups") } };
});
