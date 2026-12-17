// What the waiting pool asks of people. Nothing here opens a group or seats anybody — a person does that:
//   • a new group → the managers of the clients it suits get a task to confirm it with them;
//   • a group that gathers but for the money → the managers of those who have not paid are asked for a prepayment;
//   • enough prepaid people → the branch gets a task «Можно открывать группу».
import { prisma } from "@/lib/prisma";
import { emit } from "@/lib/crm/bus";
import { clusters, clusterState, clusterText, fits, LANG_LABEL, PATTERNS } from "./group-match";
import { groupOffers, lessonMinOf, offerText, openWishes, poolLine } from "./group-pool";
import { fmtDate } from "./time";

export const GROUP_OPEN_TASK = "Открыта группа";
export const GROUP_PREPAY_TASK = "Собирается группа";
export const GROUP_READY_TASK = "Можно открывать группу";

/** A group was created: everybody whose wish it suits is told through their own manager. */
export async function announceGroup(groupId: string): Promise<void> {
  const [offer] = await groupOffers(prisma, { id: groupId });
  if (!offer || offer.seatsLeft <= 0) return;
  const people = (await openWishes(prisma, { branchId: offer.branchId })).filter((w) => fits(w, offer));
  for (const w of people) {
    const text = `${GROUP_OPEN_TASK} «${offer.name}»: ${offerText(offer)}, старт ${fmtDate(offer.firstLessonAt)} — подходит ${w.name}. ${w.paid ? "Подтвердите с клиентом и запишите его в группу" : "Нужна предоплата, чтобы занять место"}`;
    await prisma.leadTask.create({ data: { leadId: w.leadId, text, dueAt: new Date(), assigneeId: w.responsibleId } });
    emit({ kind: "lead", leadId: w.leadId });
  }
}

/** Looks at every branch's pool and asks what has to be asked, once. Safe to call often. */
export async function watchPool(): Promise<void> {
  const branches = await prisma.branch.findMany({ where: { online: false, autodrom: false }, select: { id: true, groupMin: true } });
  for (const branch of branches) {
    try {
      const people = await openWishes(prisma, { branchId: branch.id });
      const byId = new Map(people.map((p) => [p.id, p]));
      const live = clusters(people, await lessonMinOf(prisma, branch.id)).filter((c) => c.total > 1 && clusterState(c, branch.groupMin) !== "WAITING");

      // Those who have not paid, in a cluster that would be a group: their manager asks for the prepayment.
      const asked = new Set<string>();
      for (const c of live) {
        for (const id of c.ids) {
          const w = byId.get(id)!;
          if (w.paid || w.askedAt || asked.has(id)) continue;
          asked.add(id);
          const claim = await prisma.groupWish.updateMany({ where: { id, askedAt: null, closedAt: null }, data: { askedAt: new Date() } });
          if (!claim.count) continue;
          await prisma.leadTask.create({
            data: {
              leadId: w.leadId, dueAt: new Date(), assigneeId: w.responsibleId,
              text: `${GROUP_PREPAY_TASK}: ${clusterText(c)} — ${poolLine(c, branch.groupMin)}. Напишите ${w.name}: нужна предоплата, чтобы место было за ним`,
            },
          });
          emit({ kind: "lead", leadId: w.leadId });
        }
      }

      // Enough prepaid people: the branch is told once per kind of group, and the task goes away with the reason for it.
      const ready = new Map<string, string>();
      for (const c of live) {
        if (clusterState(c, branch.groupMin) !== "READY") continue;
        const title = `${GROUP_READY_TASK}: ${PATTERNS[c.pattern].label}, ${LANG_LABEL[c.lang]}`;
        if (ready.has(title)) continue;
        const names = c.ids.map((id) => byId.get(id)!).map((w) => `${w.name}${w.paid ? "" : " (без предоплаты)"}`).join(", ");
        ready.set(title, `${clusterText(c)}. Ждут: ${names}. Откройте «Группы» → «Набор», там кнопка «Открыть группу».`);
      }
      const open = await prisma.task.findMany({ where: { branchId: branch.id, status: { not: "DONE" }, title: { startsWith: GROUP_READY_TASK } }, select: { id: true, title: true, body: true } });
      for (const t of open) {
        const body = ready.get(t.title);
        if (!body) await prisma.task.update({ where: { id: t.id }, data: { status: "DONE", completedAt: new Date() } });
        else if (body !== t.body) await prisma.task.update({ where: { id: t.id }, data: { body } });
      }
      for (const [title, body] of ready) {
        if (!open.some((t) => t.title === title)) await prisma.task.create({ data: { kind: "OTHER", title, body, branchId: branch.id } });
      }
    } catch (e) {
      console.error("[lms] watching the group pool failed", branch.id, e);
    }
  }
}
