import { prisma } from "@/lib/prisma";
import { UserError } from "@/lib/lms/errors";
import { AccessError, canSee } from "@/lib/lms/access";
import { body, route } from "@/lib/crm/api";
import { emit } from "@/lib/crm/bus";
import { logEvent, moveLead } from "@/lib/crm/leads";
import { getLead } from "@/lib/crm/queries";
import { paidOrderOf, PREPAY_STAGE } from "@/lib/lms/orders";
import { DECIDING_STAGE, NO_SHOW_STAGE, TRIAL_STAGE } from "@/lib/lms/trial-rules";
import { assertTrialMarkedTx, cancelLeadTrialsTx, hasLiveTrial, markHeldTx, markNoShowTx } from "@/lib/lms/trials";

type P = { id: string };

export const GET = route<P>(async (_req, _viewer, { id }) => {
  const lead = await getLead(id);
  return lead ?? Response.json({ error: "Сделка не найдена" }, { status: 404 });
});

const money = (n: number) => `${n.toLocaleString("ru-RU")} ₸`;

export const PATCH = route<P>(async (req, viewer, { id }) => {
  const b = await body<{ name?: string; budget?: number; tags?: string[]; responsibleId?: string | null; stageId?: string; lossReasonId?: string | null; contactName?: string }>(req);
  // «Записан на пробный» is reached by booking a trial: the browser opens the booking window on this answer.
  if (b.stageId === TRIAL_STAGE) {
    const lead = await prisma.lead.findUnique({ where: { id }, select: { stageId: true } });
    if (lead && lead.stageId !== TRIAL_STAGE && !(await hasLiveTrial(prisma, id))) {
      return Response.json({ error: "На этот этап сделка переходит, когда клиент записан на пробный. Выберите время пробного.", code: "NEED_TRIAL" }, { status: 409 });
    }
  }
  await prisma.$transaction(async (tx) => {
    const lead = await tx.lead.findUnique({ where: { id }, include: { responsible: { select: { name: true } } } });
    if (!lead) throw new UserError("Сделка не найдена");

    if (b.name !== undefined) {
      const name = String(b.name).trim();
      if (!name) throw new UserError("Название не может быть пустым");
      if (name !== lead.name) await tx.lead.update({ where: { id }, data: { name } });
    }
    if (b.budget !== undefined) {
      const budget = Math.round(Number(b.budget));
      if (!Number.isFinite(budget) || budget < 0 || budget > 1_000_000_000) throw new UserError("Бюджет — число от 0");
      if (budget !== lead.budget) {
        await tx.lead.update({ where: { id }, data: { budget } });
        await logEvent(tx, id, "FIELD", `Бюджет: ${money(lead.budget)} → ${money(budget)}`, viewer.id);
      }
    }
    if (b.tags !== undefined) {
      const tags = [...new Set(b.tags.map((t) => String(t).trim().slice(0, 40)).filter(Boolean))].slice(0, 20);
      await tx.lead.update({ where: { id }, data: { tags } });
    }
    if (b.responsibleId !== undefined && b.responsibleId !== lead.responsibleId) {
      const user = b.responsibleId ? await tx.user.findUnique({ where: { id: b.responsibleId }, select: { name: true, email: true } }) : null;
      if (b.responsibleId && !user) throw new UserError("Сотрудник не найден");
      await tx.lead.update({ where: { id }, data: { responsibleId: b.responsibleId } });
      await logEvent(tx, id, "RESPONSIBLE", `Ответственный: ${lead.responsible?.name ?? "не назначен"} → ${user ? (user.name ?? user.email) : "не назначен"}`, viewer.id);
    }
    if (b.contactName !== undefined) {
      const name = String(b.contactName).trim();
      if (!name) throw new UserError("Имя клиента не может быть пустым");
      await tx.contact.update({ where: { id: lead.contactId }, data: { name } });
    }
    if (b.stageId !== undefined && b.stageId !== lead.stageId) {
      // «Предоплата» and «Успешно реализовано» follow the money; a deal with money on it cannot be moved by hand.
      const target = await tx.leadStage.findUnique({ where: { id: b.stageId } });
      if (target && (target.id === PREPAY_STAGE || target.kind === "WON")) {
        throw new UserError(`На этап «${target.name}» сделка переходит сама, когда принята оплата. Нажмите «Оформить продажу» в карточке сделки.`);
      }
      if (await paidOrderOf(tx, id)) throw new UserError("По сделке принята оплата — этап меняется сам. Чтобы закрыть сделку, отмените заказ.");
      // The trial follows the deal: moving it says how the trial ended, a lost deal frees its slot —
      // but a deal whose trial still waits for a mark is not closed before somebody gives it.
      if (target?.id === NO_SHOW_STAGE) await markNoShowTx(tx, id, viewer.id);
      if (target?.id === DECIDING_STAGE) await markHeldTx(tx, id, viewer.id);
      if (target?.kind === "LOST") {
        await assertTrialMarkedTx(tx, id);
        await cancelLeadTrialsTx(tx, id, viewer.id);
      }
    }
    if (b.stageId !== undefined) await moveLead(tx, { leadId: id, stageId: b.stageId, lossReasonId: b.lossReasonId, authorId: viewer.id });
  });
  emit({ kind: "lead", leadId: id });
  return { ok: true };
});

/** Deleting the client's only deal also removes the client and the stored chat. */
export const DELETE = route<P>(async (_req, viewer, { id }) => {
  if (!canSee(viewer, "leadsAdmin")) throw new AccessError("Удалять сделки может только главный администратор");
  await prisma.$transaction(async (tx) => {
    const lead = await tx.lead.findUnique({ where: { id }, select: { contactId: true } });
    if (!lead) return;
    await tx.lead.delete({ where: { id } });
    if ((await tx.lead.count({ where: { contactId: lead.contactId } })) === 0) await tx.contact.delete({ where: { id: lead.contactId } });
  });
  emit({ kind: "lead", leadId: id });
  return { ok: true };
});
