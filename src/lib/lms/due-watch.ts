// Debtors in a group that is about to start (or already runs). Nothing is blocked — a person is told:
// the responsible manager gets one task per order, and the debt is shown on the dashboard and in «Долги».
import { prisma } from "@/lib/prisma";
import { emit } from "@/lib/crm/bus";
import { GROUP_WARN_DAYS } from "./due";
import { GROUP_DEBT_TASK } from "./orders";
import { orderState } from "./pricing";
import { addDays, fmtDate, fmtMoney, parseLocal, todayLocal } from "./time";

/** Opens the «Долг перед началом группы» task for every unpaid offline course whose group starts within the warning days. Safe to call often. */
export async function askGroupDebts(): Promise<void> {
  const horizon = parseLocal(addDays(todayLocal(), GROUP_WARN_DAYS + 1), "00:00");
  const sales = await prisma.sale.findMany({
    where: { cancelledAt: null, groupDebtAskedAt: null, theoryFormat: "OFFLINE", leadId: { not: null }, student: { memberships: { some: { leftAt: null, group: { firstLessonAt: { lt: horizon } } } } } },
    select: {
      id: true, amount: true, cancelledAt: true, leadId: true, payments: { select: { amount: true, cancelledAt: true } },
      lead: { select: { responsibleId: true, closedAt: true } },
      student: { select: { name: true, memberships: { where: { leftAt: null, group: { firstLessonAt: { lt: horizon } } }, select: { group: { select: { name: true, firstLessonAt: true } } }, take: 1 } } },
    },
    take: 200,
  });
  for (const s of sales) {
    const { due } = orderState(s);
    const group = s.student.memberships[0]?.group;
    if (due <= 0 || !group || !s.leadId) continue;
    try {
      const asked = await prisma.$transaction(async (tx) => {
        // Only one caller asks, however many ticks overlap.
        const claim = await tx.sale.updateMany({ where: { id: s.id, groupDebtAskedAt: null, cancelledAt: null }, data: { groupDebtAskedAt: new Date() } });
        if (!claim.count) return false;
        const started = group.firstLessonAt <= new Date();
        await tx.leadTask.create({
          data: {
            leadId: s.leadId!, dueAt: new Date(), assigneeId: s.lead?.responsibleId ?? null,
            text: `${GROUP_DEBT_TASK}: ${s.student.name} должен ${fmtMoney(due)} — «${group.name}» ${started ? "уже идёт" : `начинается ${fmtDate(group.firstLessonAt)}`}`,
          },
        });
        return true;
      });
      if (asked) emit({ kind: "lead", leadId: s.leadId });
    } catch (e) {
      console.error("[lms] asking about a group debt failed", s.id, e);
    }
  }
}
