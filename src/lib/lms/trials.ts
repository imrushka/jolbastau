/**
 * Trial lessons in the database: booking for a deal, cancelling, rescheduling (a new entry that
 * points at the one it replaces), "did not come", handing a trial to another teacher, the guard
 * that keeps every booked trial covered by the roster, and undo for the last step.
 *
 * Everything that touches the timetable runs inside scheduleTx(), the same lock as every other
 * booking; the funnel is moved in the same transaction, so a trial and its deal never disagree.
 */
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { findOpenLead, logEvent, moveLead } from "@/lib/crm/leads";
import { formatPhone, normalizePhone } from "@/lib/crm/phone";
import { assertBookable, bookTrialTx, scheduleTx, trialAvailability, trialRoster } from "./booking";
import { logChange } from "./course";
import { UserError } from "./errors";
import type { Db } from "./queries";
import { cancelReasonText, canReschedule, DECIDING_STAGE, isNoShowReason, NO_SHOW_STAGE, noShowReasonText, OUTCOME_TASK, TRIAL_STAGE, trialState, uncovered, type NoShowReason, type TrialInfo, type TrialState } from "./trial-rules";
import { orderState } from "./pricing";
import { fmtDateTime, fmtRange } from "./time";

type Tx = Prisma.TransactionClient;
const asTx = (db: Db) => db as Tx;

/** How long after an action its "Отменить" still works. */
const UNDO_MS = 2 * 60_000;

export type TrialUndo =
  | { kind: "book"; lessonId: string; prevStageId: string | null; newStudentId: string | null; newLeadId: string | null }
  | { kind: "reschedule"; lessonId: string; fromId: string; from: { status: "SCHEDULED" | "CANCELLED"; cancelReason: string | null; noShowAt: string | null }; prevStageId: string | null }
  | { kind: "cancel"; lessonId: string; taskId: string | null };

export interface TrialResult {
  lessonId: string;
  /** Deals whose cards changed (for live updates). */
  leadIds: string[];
  /** What the toast says, e.g. «Пробный записан: 14 дек., 11:00 · Ерлан». */
  text: string;
  undo: TrialUndo;
}

const trialInclude = {
  attendances: { select: { studentId: true, status: true, student: { select: { name: true } } } },
  teacher: { select: { name: true } },
  room: { select: { name: true } },
  rescheduledTo: { select: { id: true, startsAt: true } },
} as const;

const stateOf = (l: { status: string; startsAt: Date; endsAt: Date; cardSubmittedAt: Date | null; noShowAt: Date | null; attendances: { status: string }[] }, now = new Date()): TrialState =>
  trialState({ ...l, attendance: l.attendances[0]?.status ?? null }, now);

/** How many times the chain behind this trial was rescheduled (0 = the first booking). */
export async function rescheduleCount(db: Db, lesson: { rescheduledFromId: string | null }): Promise<number> {
  let n = 0;
  let from = lesson.rescheduledFromId;
  while (from && n < 50) {
    n++;
    from = (await db.lesson.findUnique({ where: { id: from }, select: { rescheduledFromId: true } }))?.rescheduledFromId ?? null;
  }
  return n;
}

/** The same for a whole list, in a few queries. */
export async function rescheduleCounts(db: Db, lessons: { id: string; rescheduledFromId: string | null }[]): Promise<Map<string, number>> {
  const parent = new Map(lessons.map((l) => [l.id, l.rescheduledFromId]));
  let missing = [...new Set(lessons.map((l) => l.rescheduledFromId).filter((x): x is string => !!x && !parent.has(x)))];
  for (let round = 0; missing.length && round < 50; round++) {
    const rows = await db.lesson.findMany({ where: { id: { in: missing } }, select: { id: true, rescheduledFromId: true } });
    for (const r of rows) parent.set(r.id, r.rescheduledFromId);
    for (const id of missing) if (!parent.has(id)) parent.set(id, null);
    missing = [...new Set(rows.map((r) => r.rescheduledFromId).filter((x): x is string => !!x && !parent.has(x)))];
  }
  const out = new Map<string, number>();
  for (const l of lessons) {
    let n = 0;
    for (let p = l.rescheduledFromId; p && n < 50; p = parent.get(p) ?? null) n++;
    out.set(l.id, n);
  }
  return out;
}

/**
 * The person a deal is about. A deal made for somebody the client brings along has its own
 * person; otherwise it is the contact, found by phone among students or created on first need.
 */
export async function leadPerson(tx: Db, leadId: string): Promise<{ studentId: string; created: boolean }> {
  const lead = await tx.lead.findUnique({ where: { id: leadId }, include: { contact: true } });
  if (!lead) throw new UserError("Сделка не найдена");
  if (lead.studentId) return { studentId: lead.studentId, created: false };
  let studentId = lead.contact.studentId;
  let created = false;
  if (!studentId) {
    if (lead.contact.phone) {
      const candidates = await tx.student.findMany({ where: { phone: { not: null }, contact: null }, select: { id: true, phone: true } });
      studentId = candidates.find((s) => normalizePhone(s.phone ?? "") === lead.contact.phone)?.id ?? null;
    }
    if (!studentId) {
      studentId = (await tx.student.create({ data: { name: lead.contact.name, phone: lead.contact.phone ? formatPhone(lead.contact.phone) : null, notes: `Из лида #${lead.number}` } })).id;
      created = true;
    }
    await tx.contact.update({ where: { id: lead.contactId }, data: { studentId } });
  }
  await tx.lead.update({ where: { id: lead.id }, data: { studentId } });
  return { studentId, created };
}

/** Somebody else comes through the same chat (a friend, a child): their own person and their own deal. */
async function dealForOther(tx: Db, leadId: string, other: { name: string; phone?: string | null }, authorId: string) {
  const name = other.name.trim();
  if (name.length < 2) throw new UserError("Введите имя человека, который придёт на пробный");
  const lead = await tx.lead.findUnique({ where: { id: leadId }, include: { contact: true } });
  if (!lead) throw new UserError("Сделка не найдена");
  const phone = other.phone ? normalizePhone(other.phone) : null;
  if (other.phone?.trim() && !phone) throw new UserError("Телефон не похож на номер — проверьте или оставьте пустым");
  const stage = await tx.leadStage.findFirst({ where: { kind: "OPEN" }, orderBy: { position: "asc" } });
  if (!stage) throw new UserError("В воронке нет рабочих этапов");
  const student = await tx.student.create({ data: { name, phone: phone ? formatPhone(phone) : null, notes: `Пришёл(а) через ${lead.contact.name}, сделка #${lead.number}` } });
  const created = await tx.lead.create({ data: { name, contactId: lead.contactId, stageId: stage.id, responsibleId: lead.responsibleId ?? authorId, studentId: student.id } });
  await logEvent(asTx(tx), created.id, "CREATED", `Сделка для другого человека из этого же чата (основная сделка: #${lead.number})`, authorId);
  await logEvent(asTx(tx), lead.id, "FIELD", `Создана сделка #${created.number} для: ${name}`, authorId);
  return { leadId: created.id, studentId: student.id };
}

/** A person has at most one trial ahead: a second one is a reschedule, not a new booking. And the last one must have its mark. */
async function assertNoLiveTrial(tx: Db, studentId: string) {
  const open = await tx.lesson.findFirst({
    where: { type: "TRIAL", status: "SCHEDULED", cardSubmittedAt: null, noShowAt: null, attendances: { some: { studentId } } },
    orderBy: { startsAt: "desc" },
    select: { startsAt: true, endsAt: true },
  });
  if (!open) return;
  if (open.endsAt > new Date()) throw new UserError(`У этого человека уже есть пробный: ${fmtRange(open.startsAt, open.endsAt)}. Перенесите его, а не записывайте второй.`);
  throw new UserError(`У этого человека есть пробный без отметки: ${fmtRange(open.startsAt, open.endsAt)}. Сначала отметьте, был он или не пришёл.`);
}

/** After a trial is on the schedule: note it on the deal and put the deal on «Записан на пробный». */
async function dealBooked(tx: Db, leadId: string, text: string, authorId: string | null) {
  const lead = await tx.lead.findUnique({ where: { id: leadId }, include: { stage: true } });
  if (!lead) return;
  await logEvent(asTx(tx), lead.id, "FIELD", text, authorId);
  const target = await tx.leadStage.findUnique({ where: { id: TRIAL_STAGE } });
  if (!target || target.kind !== "OPEN" || lead.stageId === target.id) return;
  // Forward only — except from «не пришёл», where a new booking brings the deal back.
  if (lead.stage.kind === "INBOX" || (lead.stage.kind === "OPEN" && (lead.stage.position < target.position || lead.stageId === NO_SHOW_STAGE))) {
    await moveLead(asTx(tx), { leadId: lead.id, stageId: target.id, authorId });
  }
}

export interface BookInput {
  branchId: string;
  startsAt: Date;
  teacherId?: string | null;
  notes?: string | null;
  authorId: string;
  /** Booking from a deal (chat, board). */
  leadId?: string | null;
  /** With `leadId`: not the contact but somebody they bring — gets a deal of their own. */
  other?: { name: string; phone?: string | null } | null;
  /** Booking without a deal: an existing student… */
  studentId?: string | null;
  /** …or a new person (walk-in). */
  newStudent?: { name: string; phone?: string | null } | null;
}

export function bookTrialFor(o: BookInput): Promise<TrialResult> {
  return scheduleTx(async (tx) => {
    let leadId = o.leadId ?? null;
    let studentId = o.studentId ?? null;
    let newStudentId: string | null = null;
    let newLeadId: string | null = null;
    let prevStageId: string | null = null;
    const touched: string[] = [];

    if (leadId) {
      const lead = await tx.lead.findUnique({ where: { id: leadId }, include: { stage: true } });
      if (!lead) throw new UserError("Сделка не найдена");
      if (lead.stage.kind === "WON" || lead.stage.kind === "LOST") throw new UserError("Сделка закрыта — начните новую сделку и запишите на пробный из неё");
      touched.push(lead.id);
      if (o.other) {
        const made = await dealForOther(tx, lead.id, o.other, o.authorId);
        leadId = newLeadId = made.leadId;
        studentId = newStudentId = made.studentId;
        touched.push(made.leadId);
      } else {
        const person = await leadPerson(tx, lead.id);
        studentId = person.studentId;
        if (person.created) newStudentId = person.studentId;
        prevStageId = lead.stageId;
      }
    } else if (studentId) {
      // No deal given: the trial still joins the client's open deal, if there is one.
      const contact = await tx.contact.findUnique({ where: { studentId }, select: { id: true } });
      const own = await tx.lead.findFirst({ where: { studentId, stage: { kind: { in: ["INBOX", "OPEN"] } } }, orderBy: { createdAt: "desc" }, select: { id: true, stageId: true } });
      const open = own ?? (contact ? await findOpenLead(asTx(tx), contact.id) : null);
      if (open) {
        leadId = open.id;
        prevStageId = open.stageId;
        touched.push(open.id);
      }
    } else {
      const name = o.newStudent?.name.trim() ?? "";
      if (name.length < 2) throw new UserError("Выберите студента или введите имя нового");
      const phone = o.newStudent?.phone ? normalizePhone(o.newStudent.phone) : null;
      if (o.newStudent?.phone?.trim() && !phone) throw new UserError("Телефон не похож на номер — проверьте или оставьте пустым");
      studentId = newStudentId = (await tx.student.create({ data: { name, phone: phone ? formatPhone(phone) : null } })).id;
    }

    await assertNoLiveTrial(tx, studentId!);
    const lesson = await bookTrialTx(tx, { branchId: o.branchId, startsAt: o.startsAt, teacherId: o.teacherId, studentId, notes: o.notes, leadId, createdById: o.authorId });
    const teacher = lesson.teacherId ? await tx.teacher.findUnique({ where: { id: lesson.teacherId }, select: { name: true } }) : null;
    const when = fmtDateTime(lesson.startsAt);
    await logChange(tx, { branchId: lesson.branchId, lessonId: lesson.id, authorId: o.authorId, summary: `Пробный записан: ${fmtRange(lesson.startsAt, lesson.endsAt)} · ${teacher?.name ?? "—"}` });
    if (leadId) await dealBooked(tx, leadId, `Записан на пробный урок: ${when}`, o.authorId);
    return {
      lessonId: lesson.id,
      leadIds: touched,
      text: `Пробный записан: ${when} · ${teacher?.name ?? ""}`,
      undo: { kind: "book", lessonId: lesson.id, prevStageId, newStudentId, newLeadId },
    };
  });
}

/** Takes a trial off the schedule. The deal stays where it is: the next step is «Перенести». */
export async function cancelTrialTx(tx: Db, lessonId: string, reason: string, authorId: string | null, o: { task?: boolean } = {}): Promise<{ leadId: string | null; taskId: string | null; text: string }> {
  const l = await tx.lesson.findUnique({ where: { id: lessonId }, include: trialInclude });
  if (!l || l.type !== "TRIAL") throw new UserError("Пробный не найден");
  const state = stateOf(l);
  if (state === "CANCELLED") throw new UserError("Этот пробный уже отменён");
  if (state !== "UPCOMING") throw new UserError(state === "NOW" ? "Пробный уже идёт — отменить нельзя" : "Пробный уже прошёл — его можно только перенести");
  await tx.lesson.update({ where: { id: l.id }, data: { status: "CANCELLED", cancelReason: reason } });
  const why = cancelReasonText(reason);
  const range = fmtRange(l.startsAt, l.endsAt);
  await logChange(tx, { branchId: l.branchId, lessonId: l.id, authorId, summary: `Пробный ${range} отменён: ${why}` });
  let taskId: string | null = null;
  if (l.leadId) {
    await logEvent(asTx(tx), l.leadId, "FIELD", `Пробный урок ${range} отменён: ${why}`, authorId);
    if (o.task) {
      const lead = await tx.lead.findUnique({ where: { id: l.leadId }, select: { responsibleId: true, closedAt: true } });
      if (lead && !lead.closedAt) {
        taskId = (await tx.leadTask.create({ data: { leadId: l.leadId, text: `Пробный ${range} отменён (${why}) — сообщить клиенту и перенести`, dueAt: new Date(Date.now() + 30 * 60_000), assigneeId: lead.responsibleId ?? authorId } })).id;
      }
    }
  }
  return { leadId: l.leadId, taskId, text: `Пробный отменён: ${range}` };
}

export function cancelTrial(lessonId: string, reason: string, authorId: string): Promise<TrialResult> {
  return scheduleTx(async (tx) => {
    // The client must hear about it when it was not their own wish.
    const done = await cancelTrialTx(tx, lessonId, reason, authorId, { task: !reason.startsWith("CLIENT") });
    return { lessonId, leadIds: done.leadId ? [done.leadId] : [], text: done.text, undo: { kind: "cancel", lessonId, taskId: done.taskId } };
  });
}

/**
 * A new trial in place of one that will not happen (cancelled, still ahead) or that the client
 * missed. The old entry stays in the list as it was; the new one points at it and counts.
 */
export function rescheduleTrial(o: { fromId: string; branchId: string; startsAt: Date; teacherId?: string | null; authorId: string }): Promise<TrialResult> {
  return scheduleTx(async (tx) => {
    const from = await tx.lesson.findUnique({ where: { id: o.fromId }, include: trialInclude });
    if (!from || from.type !== "TRIAL") throw new UserError("Пробный не найден");
    const state = stateOf(from);
    if (from.rescheduledTo) throw new UserError(`Этот пробный уже перенесён на ${fmtDateTime(from.rescheduledTo.startsAt)} — переносите последнюю запись`);
    if (!canReschedule(state)) {
      throw new UserError(
        state === "PENDING" ? "Пробный прошёл, но итог не отмечен. Отметьте «Не пришёл» — тогда его можно перенести"
        : state === "DONE" ? "Клиент был на этом пробном. Если это ошибка — исправьте отметку на «Не пришёл», тогда его можно перенести"
        : "Пробный идёт прямо сейчас",
      );
    }
    const studentId = from.attendances[0]?.studentId;
    if (!studentId) throw new UserError("У пробного нет клиента");
    const was = { status: from.status as "SCHEDULED" | "CANCELLED", cancelReason: from.cancelReason, noShowAt: from.noShowAt?.toISOString() ?? null };
    const lead = from.leadId ? await tx.lead.findUnique({ where: { id: from.leadId }, select: { stageId: true, stage: { select: { kind: true } } } }) : null;
    if (lead?.stage.kind === "LOST") throw new UserError("Сделка закрыта как отказ — верните её в работу или начните новую, и запишите на пробный оттуда");

    // Still ahead: it gives up its slot.
    if (state === "UPCOMING") await tx.lesson.update({ where: { id: from.id }, data: { status: "CANCELLED", cancelReason: "RESCHEDULED" } });

    const lesson = await bookTrialTx(tx, { branchId: o.branchId, startsAt: o.startsAt, teacherId: o.teacherId, studentId, leadId: from.leadId, rescheduledFromId: from.id, createdById: o.authorId });
    const n = await rescheduleCount(tx, lesson);
    const teacher = lesson.teacherId ? await tx.teacher.findUnique({ where: { id: lesson.teacherId }, select: { name: true } }) : null;
    const move = `${fmtRange(from.startsAt, from.endsAt)} → ${fmtRange(lesson.startsAt, lesson.endsAt)}`;
    await logChange(tx, { branchId: from.branchId, lessonId: from.id, authorId: o.authorId, summary: `Перенесён на ${fmtRange(lesson.startsAt, lesson.endsAt)}` });
    await logChange(tx, { branchId: lesson.branchId, lessonId: lesson.id, authorId: o.authorId, summary: `Пробный перенесён (перенос №${n}): ${move} · ${teacher?.name ?? "—"}` });
    if (from.leadId) await dealBooked(tx, from.leadId, `Пробный урок перенесён (перенос №${n}): ${move}`, o.authorId);
    return {
      lessonId: lesson.id,
      leadIds: from.leadId ? [from.leadId] : [],
      text: `Пробный перенесён на ${fmtDateTime(lesson.startsAt)} · перенос №${n}`,
      undo: { kind: "reschedule", lessonId: lesson.id, fromId: from.id, from: was, prevStageId: lead?.stageId ?? null },
    };
  });
}

export type TrialOutcome = "HELD" | "NO_SHOW";
type MarkedTrial = { id: string; branchId: string; leadId: string | null; startsAt: Date; endsAt: Date; teacherId: string | null; cardSubmittedAt: Date | null; paidMinutes: number | null; noShowReason: string | null };

const outcomeOf = (state: TrialState): TrialOutcome | null => (state === "DONE" ? "HELD" : state === "NO_SHOW" ? "NO_SHOW" : null);

/**
 * Writes the mark of a trial: the client came, did not come, or — taking a mark back — nothing yet.
 * Only a trial the client came to is a conducted lesson: the teacher's time is recorded for pay
 * then, and not for a no-show. Either mark closes the task that asked for it.
 */
async function writeOutcomeTx(tx: Db, l: MarkedTrial, outcome: TrialOutcome | null, reason: NoShowReason | null, authorId: string | null, summary: string): Promise<void> {
  if (outcome === null) {
    // Waiting again, so the manager is asked again.
    await tx.lesson.update({ where: { id: l.id }, data: { cardSubmittedAt: null, cardSubmittedById: null, paidMinutes: null, paidRate: null, noShowAt: null, noShowReason: null, outcomeAskedAt: null } });
    await tx.attendance.updateMany({ where: { lessonId: l.id }, data: { status: "EXPECTED" } });
  } else {
    const held = outcome === "HELD";
    const teacher = held && l.paidMinutes == null && l.teacherId ? await tx.teacher.findUnique({ where: { id: l.teacherId }, select: { hourlyRate: true } }) : null;
    await tx.lesson.update({
      where: { id: l.id },
      data: held
        ? {
            cardSubmittedAt: l.cardSubmittedAt ?? new Date(),
            cardSubmittedById: authorId,
            ...(teacher ? { paidMinutes: Math.round((l.endsAt.getTime() - l.startsAt.getTime()) / 60_000), paidRate: teacher.hourlyRate } : {}),
            noShowAt: null,
            noShowReason: null,
          }
        // No trial was conducted: nothing for payroll, also when a "held" mark is corrected to "did not come".
        : { cardSubmittedAt: null, cardSubmittedById: null, paidMinutes: null, paidRate: null, noShowAt: new Date(), noShowReason: reason },
    });
    await tx.attendance.updateMany({ where: { lessonId: l.id }, data: { status: outcome === "HELD" ? "PRESENT" : "ABSENT" } });
    if (l.leadId) {
      await tx.leadTask.updateMany({ where: { leadId: l.leadId, doneAt: null, text: { startsWith: OUTCOME_TASK } }, data: { doneAt: new Date(), result: outcome === "HELD" ? "Был на пробном" : "Не пришёл" } });
    }
  }
  await logChange(tx, { branchId: l.branchId, lessonId: l.id, authorId, summary });
}

/** The trial a deal is about now: the latest entry that was not replaced by a reschedule. */
const dealTrial = (tx: Db, leadId: string) =>
  tx.lesson.findFirst({ where: { type: "TRIAL", leadId, status: "SCHEDULED", rescheduledTo: { is: null } }, orderBy: { startsAt: "desc" }, include: trialInclude });

/** The deal was dragged to «Пробный не пройден»: its trial gets the same mark. Why the client was not there is asked on the card. */
export async function markNoShowTx(tx: Db, leadId: string, authorId: string | null): Promise<void> {
  const l = await dealTrial(tx, leadId);
  if (!l) return;
  const state = stateOf(l);
  if (state === "UPCOMING" || state === "NOW") {
    throw new UserError(`Пробный ещё впереди (${fmtRange(l.startsAt, l.endsAt)}). Если клиент не придёт — отмените или перенесите пробный в карточке сделки.`);
  }
  if (state !== "PENDING" && state !== "DONE") return;
  await writeOutcomeTx(tx, l, "NO_SHOW", null, authorId, "Отмечено менеджером: клиент не пришёл");
  await logEvent(asTx(tx), leadId, "FIELD", `Не пришёл на пробный урок ${fmtRange(l.startsAt, l.endsAt)}`, authorId);
}

/** The deal was dragged to «Принимают решение» while its trial waited for a mark: the client was there. */
export async function markHeldTx(tx: Db, leadId: string, authorId: string | null): Promise<void> {
  const l = await dealTrial(tx, leadId);
  if (!l || stateOf(l) !== "PENDING") return;
  await writeOutcomeTx(tx, l, "HELD", null, authorId, "Отмечено менеджером: клиент был на пробном");
  await logEvent(asTx(tx), leadId, "FIELD", `Был на пробном уроке ${fmtRange(l.startsAt, l.endsAt)}`, authorId);
}

/** A deal is not closed as lost while its trial has no mark: the answer decides the statistics and the teacher's pay. */
export async function assertTrialMarkedTx(tx: Db, leadId: string): Promise<void> {
  const l = await dealTrial(tx, leadId);
  if (!l) return;
  const state = stateOf(l);
  if (state === "NOW") throw new UserError(`Пробный идёт прямо сейчас (${fmtRange(l.startsAt, l.endsAt)}). Закройте сделку после него.`);
  if (state === "PENDING") throw new UserError(`Сначала отметьте в карточке сделки, был ли клиент на пробном ${fmtRange(l.startsAt, l.endsAt)}, — потом закрывайте сделку.`);
}

/** Buying is the strongest mark: a trial that has started and has no mark yet counts as held. */
export async function heldByPurchaseTx(tx: Db, o: { leadId: string | null; studentId: string }, authorId: string | null): Promise<void> {
  const trials = await tx.lesson.findMany({
    where: {
      type: "TRIAL", status: "SCHEDULED", cardSubmittedAt: null, noShowAt: null, startsAt: { lte: new Date() }, rescheduledTo: { is: null },
      OR: [...(o.leadId ? [{ leadId: o.leadId }] : []), { attendances: { some: { studentId: o.studentId } } }],
    },
  });
  for (const l of trials) {
    await writeOutcomeTx(tx, l, "HELD", null, authorId, "Клиент оформил покупку — пробный отмечен как проведённый");
    if (l.leadId) await logEvent(asTx(tx), l.leadId, "FIELD", `Был на пробном уроке ${fmtRange(l.startsAt, l.endsAt)} (отмечено при оформлении покупки)`, authorId);
  }
}

export interface OutcomeResult {
  leadIds: string[];
  text: string;
  changed: boolean;
  /** What the mark was before — for «Отменить». */
  prev: { outcome: TrialOutcome | null; reason: NoShowReason | null };
}

/**
 * The manager's word on a trial that has started: the client came, or did not — and if not, whether
 * they had warned. This is the only mark a trial gets; nothing closes it by itself. `null` takes the
 * mark back. The deal follows unless money is already on it.
 */
export function setTrialOutcome(lessonId: string, outcome: TrialOutcome | null, reason: NoShowReason | null, authorId: string): Promise<OutcomeResult> {
  return prisma.$transaction(async (tx) => {
    const l = await tx.lesson.findUnique({ where: { id: lessonId }, include: trialInclude });
    if (!l || l.type !== "TRIAL") throw new UserError("Пробный не найден");
    const state = stateOf(l);
    const name = l.attendances[0]?.student.name ?? "клиент";
    if (state === "CANCELLED") throw new UserError("Пробный отменён");
    if (state === "UPCOMING") throw new UserError("Пробный ещё не начался. Если клиент не придёт — отмените или перенесите его");
    if (l.rescheduledTo) throw new UserError(`Этот пробный уже перенесён на ${fmtDateTime(l.rescheduledTo.startsAt)} — отметка относится к новой записи`);
    const leadIds = l.leadId ? [l.leadId] : [];
    const was = outcomeOf(state);
    const wasReason = isNoShowReason(l.noShowReason) ? l.noShowReason : null;
    const prev = { outcome: was, reason: wasReason };
    const why = outcome === "NO_SHOW" ? (reason ?? wasReason) : null;
    const said = outcome === "HELD" ? `${name}: был на пробном` : outcome === "NO_SHOW" ? `${name}: не пришёл на пробный` : `${name}: отметка снята`;
    if (outcome === was && why === wasReason) return { leadIds, text: said, changed: false, prev };

    const range = fmtRange(l.startsAt, l.endsAt);
    const fixing = was !== null && outcome !== null && was !== outcome;
    await writeOutcomeTx(
      tx, l, outcome, why, authorId,
      outcome === "HELD" ? (fixing ? "Отметка исправлена: клиент был на пробном" : "Отмечено менеджером: клиент был на пробном")
        : outcome === "NO_SHOW" ? `Отмечено менеджером: клиент не пришёл${why ? ` (${noShowReasonText(why)})` : ""}`
        : "Отметка снята — пробный снова ждёт отметки",
    );

    if (l.leadId) {
      await logEvent(
        asTx(tx), l.leadId, "FIELD",
        outcome === "HELD" ? `Был на пробном уроке ${range}${fixing ? " (отметка исправлена)" : ""}`
          : outcome === "NO_SHOW" ? `Не пришёл на пробный урок ${range}${why ? `: ${noShowReasonText(why)}` : ""}`
          : `Отметка о пробном уроке ${range} снята`,
        authorId,
      );
      if (outcome !== was) {
        const lead = await tx.lead.findUnique({ where: { id: l.leadId }, select: { stageId: true, stage: { select: { kind: true, position: true } } } });
        const sales = await tx.sale.findMany({ where: { leadId: l.leadId, cancelledAt: null }, include: { payments: true } });
        const paid = sales.some((s) => orderState(s).paid > 0);
        const deciding = await tx.leadStage.findUnique({ where: { id: DECIDING_STAGE } });
        const target = await tx.leadStage.findUnique({ where: { id: outcome === "HELD" ? DECIDING_STAGE : outcome === "NO_SHOW" ? NO_SHOW_STAGE : TRIAL_STAGE } });
        // Up to «Принимают решение» the deal follows the trial; taking a mark back only undoes the move it made.
        const movable = !!lead && (outcome === null
          ? lead.stageId === DECIDING_STAGE || lead.stageId === NO_SHOW_STAGE
          : lead.stage.kind === "INBOX" || (lead.stage.kind === "OPEN" && (!deciding || lead.stage.position <= deciding.position)));
        // A deal with money on it follows the money; a closed one stays closed.
        if (lead && target && target.kind === "OPEN" && movable && !paid && lead.stageId !== target.id) {
          await moveLead(asTx(tx), { leadId: l.leadId, stageId: target.id, authorId });
        }
      }
    }
    return { leadIds, text: said, changed: true, prev };
  });
}

/** A deal closed as lost gives its trial slot back. */
export async function cancelLeadTrialsTx(tx: Db, leadId: string, authorId: string | null): Promise<void> {
  const ahead = await tx.lesson.findMany({ where: { type: "TRIAL", leadId, status: "SCHEDULED", startsAt: { gt: new Date() } }, select: { id: true } });
  for (const l of ahead) await cancelTrialTx(tx, l.id, "DEAL_CLOSED", authorId);
}

/** The deal has a trial that is still going to happen. */
export async function hasLiveTrial(db: Db, leadId: string): Promise<boolean> {
  return (await db.lesson.count({ where: { type: "TRIAL", leadId, status: "SCHEDULED", endsAt: { gt: new Date() } } })) > 0;
}

/** Gives an upcoming trial to another teacher who is free and on the roster then. */
export function setTrialTeacher(lessonId: string, teacherId: string, authorId: string): Promise<{ leadId: string | null; text: string }> {
  return scheduleTx(async (tx) => {
    const l = await tx.lesson.findUnique({ where: { id: lessonId }, include: trialInclude });
    if (!l || l.type !== "TRIAL") throw new UserError("Пробный не найден");
    if (stateOf(l) !== "UPCOMING") throw new UserError("Сменить преподавателя можно только у пробного, который ещё не начался");
    if (l.teacherId === teacherId) return { leadId: l.leadId, text: "Преподаватель не изменился" };
    const avail = await trialAvailability(l.branchId, l, tx);
    if (!avail.teacherIds.includes(teacherId)) throw new UserError("Этот преподаватель не работает по графику в это время или уже занят");
    const next = await tx.teacher.findUniqueOrThrow({ where: { id: teacherId }, select: { name: true } });
    await tx.lesson.update({ where: { id: l.id }, data: { teacherId } });
    await logChange(tx, { branchId: l.branchId, lessonId: l.id, authorId, summary: `Преподаватель: ${l.teacher?.name ?? "—"} → ${next.name}` });
    if (l.leadId) await logEvent(asTx(tx), l.leadId, "FIELD", `Пробный ${fmtRange(l.startsAt, l.endsAt)}: преподаватель ${l.teacher?.name ?? "—"} → ${next.name}`, authorId);
    return { leadId: l.leadId, text: `Пробный ${fmtDateTime(l.startsAt)}: теперь ведёт ${next.name}` };
  });
}

/** Hands every upcoming trial of a teacher at a branch to the first free colleague; reports what is left. */
export function handOverTrials(teacherId: string, branchId: string, authorId: string): Promise<{ moved: number; left: string[] }> {
  return scheduleTx(async (tx) => {
    const trials = await tx.lesson.findMany({ where: { type: "TRIAL", teacherId, branchId, status: "SCHEDULED", startsAt: { gt: new Date() } }, orderBy: { startsAt: "asc" }, include: trialInclude });
    let moved = 0;
    const left: string[] = [];
    for (const l of trials) {
      const next = (await trialAvailability(l.branchId, l, tx)).teacherIds.find((t) => t !== teacherId);
      if (!next) {
        left.push(fmtRange(l.startsAt, l.endsAt));
        continue;
      }
      const name = (await tx.teacher.findUniqueOrThrow({ where: { id: next }, select: { name: true } })).name;
      await tx.lesson.update({ where: { id: l.id }, data: { teacherId: next } });
      await logChange(tx, { branchId: l.branchId, lessonId: l.id, authorId, summary: `Преподаватель: ${l.teacher?.name ?? "—"} → ${name} (передано при изменении графика)` });
      if (l.leadId) await logEvent(asTx(tx), l.leadId, "FIELD", `Пробный ${fmtRange(l.startsAt, l.endsAt)}: преподаватель ${l.teacher?.name ?? "—"} → ${name}`, authorId);
      moved++;
    }
    return { moved, left };
  });
}

/**
 * The guard behind every roster, branch-hours and trial-room change: call it inside the same
 * transaction after the change. If a booked trial would be left without its teacher, its room
 * or an open branch, it throws — the change rolls back and the manager sees which trials to
 * hand over, reschedule or cancel first.
 */
export async function assertTrialsCovered(tx: Db, scope: { branchId?: string; teacherId?: string }): Promise<void> {
  const trials = await tx.lesson.findMany({
    where: { type: "TRIAL", status: "SCHEDULED", endsAt: { gt: new Date() }, ...(scope.branchId ? { branchId: scope.branchId } : {}), ...(scope.teacherId ? { teacherId: scope.teacherId } : {}) },
    orderBy: { startsAt: "asc" },
    select: { id: true, branchId: true, teacherId: true, roomId: true, startsAt: true, endsAt: true, teacher: { select: { name: true } }, attendances: { select: { student: { select: { name: true } } } } },
  });
  if (trials.length === 0) return;
  const problems: string[] = [];
  for (const branchId of new Set(trials.map((t) => t.branchId))) {
    const [branch, roster, rooms] = await Promise.all([
      tx.branch.findUniqueOrThrow({ where: { id: branchId } }),
      trialRoster(branchId, tx),
      tx.room.findMany({ where: { branchId, trialPriority: { not: null } }, select: { id: true } }),
    ]);
    for (const t of trials.filter((x) => x.branchId === branchId)) {
      const why = uncovered({ slot: t, teacherId: t.teacherId, roomId: t.roomId, branch, roster: roster.windows, memberIds: roster.order, trialRoomIds: rooms.map((r) => r.id) });
      if (why) problems.push(`${fmtRange(t.startsAt, t.endsAt)} · ${t.attendances[0]?.student.name ?? "клиент"} · ${t.teacher?.name ?? "без преподавателя"} — ${why}`);
    }
  }
  if (problems.length === 0) return;
  const head = problems.slice(0, 4).join("; ");
  throw new UserError(
    `Так нельзя: ${problems.length === 1 ? "останется пробный, который" : `останутся пробные (${problems.length}), которые`} некому или негде провести. ${head}${problems.length > 4 ? ` и ещё ${problems.length - 4}` : ""}. Сначала ${problems.length === 1 ? "передайте его" : "передайте их"} другому преподавателю, перенесите или отмените — в разделе «Пробные».`,
  );
}

/** Takes back the last step, if it was this user's and only moments ago. */
export function undoTrial(u: TrialUndo, viewerId: string): Promise<{ leadIds: string[]; text: string }> {
  return scheduleTx(async (tx) => {
    const fresh = (d: Date) => Date.now() - d.getTime() < UNDO_MS;
    const gone = new UserError("Отменить уже нельзя — прошло слишком много времени или запись изменилась");
    const l = await tx.lesson.findUnique({ where: { id: u.lessonId }, include: trialInclude });
    if (!l || l.type !== "TRIAL" || l.cardSubmittedAt) throw gone;
    const leadIds = l.leadId ? [l.leadId] : [];

    const stageBack = async (leadId: string | null, prevStageId: string | null, note: string) => {
      if (!leadId) return;
      await logEvent(asTx(tx), leadId, "FIELD", note, viewerId);
      const lead = await tx.lead.findUnique({ where: { id: leadId }, select: { stageId: true } });
      const prev = prevStageId ? await tx.leadStage.findUnique({ where: { id: prevStageId } }) : null;
      if (lead?.stageId === TRIAL_STAGE && prev && prev.id !== TRIAL_STAGE && (prev.kind === "INBOX" || prev.kind === "OPEN")) {
        await moveLead(asTx(tx), { leadId, stageId: prev.id, authorId: viewerId });
      }
    };
    const dropLesson = async () => {
      await tx.scheduleChange.deleteMany({ where: { lessonId: l.id } });
      await tx.lesson.delete({ where: { id: l.id } });
    };

    if (u.kind === "cancel") {
      const last = await tx.scheduleChange.findFirst({ where: { lessonId: l.id }, orderBy: { createdAt: "desc" } });
      if (l.status !== "CANCELLED" || !last || last.authorId !== viewerId || !fresh(last.createdAt)) throw gone;
      await assertBookable({ branchId: l.branchId, slots: [l], teacherId: l.teacherId, roomId: l.roomId, studentIds: l.attendances.map((a) => a.studentId), excludeLessonIds: [l.id] }, tx);
      await tx.lesson.update({ where: { id: l.id }, data: { status: "SCHEDULED", cancelReason: null } });
      await logChange(tx, { branchId: l.branchId, lessonId: l.id, authorId: viewerId, summary: "Отмена пробного отменена — он снова в расписании" });
      if (u.taskId) await tx.leadTask.deleteMany({ where: { id: u.taskId, leadId: l.leadId ?? "-", doneAt: null } });
      if (l.leadId) await logEvent(asTx(tx), l.leadId, "FIELD", `Пробный урок ${fmtRange(l.startsAt, l.endsAt)} снова в расписании`, viewerId);
      return { leadIds, text: "Пробный снова в расписании" };
    }

    if (l.createdById !== viewerId || !fresh(l.createdAt) || l.status !== "SCHEDULED") throw gone;

    if (u.kind === "reschedule") {
      const from = await tx.lesson.findUnique({ where: { id: u.fromId }, include: trialInclude });
      if (!from || l.rescheduledFromId !== from.id) throw gone;
      await dropLesson();
      if (u.from.status === "SCHEDULED" && from.status === "CANCELLED") {
        if (from.startsAt > new Date()) await assertBookable({ branchId: from.branchId, slots: [from], teacherId: from.teacherId, roomId: from.roomId, studentIds: from.attendances.map((a) => a.studentId), excludeLessonIds: [from.id] }, tx);
      }
      await tx.lesson.update({ where: { id: from.id }, data: { status: u.from.status, cancelReason: u.from.cancelReason, noShowAt: u.from.noShowAt ? new Date(u.from.noShowAt) : null } });
      await logChange(tx, { branchId: from.branchId, lessonId: from.id, authorId: viewerId, summary: "Перенос отменён — запись возвращена как была" });
      await stageBack(l.leadId, u.prevStageId, "Перенос пробного урока отменён");
      return { leadIds, text: "Перенос отменён" };
    }

    // A booking: the trial goes, and with it what was created only for it.
    const studentId = l.attendances[0]?.studentId ?? null;
    await dropLesson();
    if (u.newLeadId && u.newLeadId === l.leadId) {
      const made = await tx.lead.findUnique({ where: { id: u.newLeadId }, include: { _count: { select: { sales: true, trials: true } } } });
      if (made && fresh(made.createdAt) && made._count.sales === 0 && made._count.trials === 0) await tx.lead.delete({ where: { id: made.id } });
    } else {
      await stageBack(l.leadId, u.prevStageId, "Запись на пробный урок отменена");
    }
    if (u.newStudentId && u.newStudentId === studentId) {
      const s = await tx.student.findUnique({ where: { id: studentId }, include: { _count: { select: { sales: true, attendances: true, memberships: true, refunds: true } } } });
      if (s && fresh(s.createdAt) && s._count.sales + s._count.attendances + s._count.memberships + s._count.refunds === 0) await tx.student.delete({ where: { id: s.id } });
    }
    return { leadIds: [...new Set([...leadIds, ...(u.newLeadId ? [u.newLeadId] : [])])], text: "Запись на пробный отменена" };
  });
}

/** The current trial of each deal (the latest entry of its chain), for the deal card and the chat. */
export async function leadTrials(leadIds: string[], db: Db = prisma): Promise<Map<string, TrialInfo>> {
  const out = new Map<string, TrialInfo>();
  if (leadIds.length === 0) return out;
  const rows = await db.lesson.findMany({
    where: { type: "TRIAL", leadId: { in: leadIds }, rescheduledTo: { is: null } },
    orderBy: { createdAt: "desc" },
    include: { branch: { select: { name: true } }, teacher: { select: { name: true } }, room: { select: { name: true } }, attendances: { select: { studentId: true, status: true, student: { select: { name: true } } } } },
  });
  const latest = rows.filter((r) => r.leadId && !out.has(r.leadId) && out.set(r.leadId, null as unknown as TrialInfo));
  const counts = await rescheduleCounts(db, latest);
  const now = new Date();
  for (const r of latest) {
    out.set(r.leadId!, {
      id: r.id, startsAt: r.startsAt.toISOString(), endsAt: r.endsAt.toISOString(), state: stateOf(r, now),
      branchId: r.branchId, branchName: r.branch.name, teacherName: r.teacher?.name ?? null, roomName: r.room?.name ?? null,
      studentId: r.attendances[0]?.studentId ?? null, studentName: r.attendances[0]?.student.name ?? null,
      reschedules: counts.get(r.id) ?? 0, cancelReason: cancelReasonText(r.cancelReason),
      noShowReason: isNoShowReason(r.noShowReason) ? r.noShowReason : null,
    });
  }
  return out;
}
