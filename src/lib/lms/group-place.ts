// Giving a student a seat in a theory group: one place for the rules, used by the group page,
// the deal card and the order page.
import { UserError } from "./errors";
import { daysText, hhmm } from "./group-match";
import { orderState } from "./pricing";
import { conflictMessage, findConflicts, getBalance, type Db } from "./queries";
import { fmtDate, fmtHours, fmtMoney, localParts, minutesBetween, SLOT_MIN, todayLocal } from "./time";

/** Ends the student's current membership and drops their future lessons in that group. */
export async function leaveGroup(db: Db, membershipId: string, groupId: string, studentId: string) {
  const now = new Date();
  await db.groupMembership.update({ where: { id: membershipId }, data: { leftAt: now } });
  await db.attendance.deleteMany({ where: { studentId, lesson: { groupId, startsAt: { gt: now } } } });
}

export interface Placement {
  /** For the person who pressed the button. */
  message: string;
  /** Deals to refresh in open browsers. */
  leadIds: string[];
  groupId: string;
}

/**
 * Puts a student into a group, inside a schedule transaction. A student sits in one group at a time:
 * with `mayMove` they are moved out of the old one, without it the seat is refused.
 * `needPrepaid`: a seat is held by money — at least a prepayment on an order with offline theory.
 * The person's open wishes for a group are closed, and the deals of their course get a line in the history.
 */
export async function placeInGroup(tx: Db, o: {
  groupId: string;
  studentId: string;
  authorId: string;
  /** May this person take the student out of a group of that branch? Null: moving is not theirs to do. */
  mayMove: ((branchId: string) => boolean) | null;
  needPrepaid: boolean;
}): Promise<Placement> {
  const group = await tx.group.findUniqueOrThrow({
    where: { id: o.groupId },
    include: { room: true, _count: { select: { memberships: { where: { leftAt: null } } } } },
  });
  const student = await tx.student.findUniqueOrThrow({ where: { id: o.studentId } });
  const studentId = student.id;

  const current = await tx.groupMembership.findFirst({ where: { studentId, leftAt: null }, include: { group: true } });
  if (current?.groupId === group.id) throw new UserError("Студент уже в этой группе");
  if (current && !o.mayMove) throw new UserError(`${student.name} уже в «${current.group.name}». Перевод в другую группу делает менеджер филиала — на странице группы.`);
  if (group._count.memberships >= group.room.capacity) {
    throw new UserError(`Группа заполнена: аудитория «${group.room.name}» вмещает ${group.room.capacity}`);
  }
  if (current && !o.mayMove!(current.group.branchId)) {
    throw new UserError(`Студент сейчас в «${current.group.name}» другого филиала — его должен убрать менеджер того филиала`);
  }

  const courses = await tx.sale.findMany({
    where: { studentId, cancelledAt: null, theoryFormat: "OFFLINE" },
    select: { amount: true, cancelledAt: true, dueDay: true, leadId: true, payments: { select: { amount: true, cancelledAt: true } } },
  });
  if (o.needPrepaid && !courses.some((s) => orderState(s).paid > 0)) {
    throw new UserError(`Место в группе занимается после предоплаты: у ${student.name} нет оплаты по курсу с очной теорией. Сначала примите предоплату.`);
  }

  const now = new Date();
  const balance = await getBalance(studentId, tx);
  // Moving frees up the old group's future lessons, so count their hours back in.
  const freedLessons = current
    ? await tx.lesson.findMany({
        where: { groupId: current.groupId, startsAt: { gt: now }, status: "SCHEDULED", attendances: { some: { studentId, status: { not: "EXCUSED" } } } },
        select: { startsAt: true, endsAt: true },
      })
    : [];
  const available = balance.theory.available + freedLessons.reduce((n, l) => n + minutesBetween(l.startsAt, l.endsAt), 0);
  if (available < SLOT_MIN) throw new UserError(`У ${student.name} нет оплаченных часов теории. Сначала оформите продажу.`);

  const future = await tx.lesson.findMany({
    where: { groupId: group.id, startsAt: { gt: now }, status: "SCHEDULED" },
    select: { id: true, startsAt: true, endsAt: true },
    orderBy: { startsAt: "asc" },
  });
  const oldLessons = current ? (await tx.lesson.findMany({ where: { groupId: current.groupId }, select: { id: true } })).map((l) => l.id) : [];
  const clashes = await findConflicts({ slots: future, studentIds: [studentId], excludeLessonIds: oldLessons }, tx);
  if (clashes.length) throw new UserError(`Пересечения: ${conflictMessage(clashes)}`);

  if (current) await leaveGroup(tx, current.id, current.groupId, studentId);
  await tx.groupMembership.create({ data: { groupId: group.id, studentId } });
  await tx.attendance.createMany({ data: future.map((l) => ({ lessonId: l.id, studentId })), skipDuplicates: true });

  // The seat is found: the person's wishes for a group have done their job.
  const wishes = await tx.groupWish.findMany({
    where: { closedAt: null, lead: { OR: [{ studentId }, { studentId: null, contact: { studentId } }] } },
    select: { id: true, leadId: true },
  });
  if (wishes.length) await tx.groupWish.updateMany({ where: { id: { in: wishes.map((w) => w.id) } }, data: { closedAt: now, closeReason: "PLACED" } });
  const started = group.firstLessonAt <= now;
  const parts = future.map((l) => ({ p: localParts(l.startsAt), end: localParts(l.startsAt).minutes + minutesBetween(l.startsAt, l.endsAt) }));
  const hours = parts.length
    ? `${daysText([...new Set(parts.map((x) => x.p.weekday))])} ${hhmm(Math.min(...parts.map((x) => x.p.minutes)))}–${hhmm(Math.max(...parts.map((x) => x.end)))}`
    : `${daysText(group.weekdays)} с ${hhmm(localParts(group.firstLessonAt).minutes)}`;
  const when = `${hours}, ${started ? "группа уже идёт" : `старт ${fmtDate(group.firstLessonAt)}`}`;
  const leadIds = [...new Set([...courses.map((s) => s.leadId), ...wishes.map((w) => w.leadId)].filter((id): id is string => !!id))];
  // The seat answers the questions the pool had asked about this person.
  if (leadIds.length) {
    await tx.leadTask.updateMany({
      where: { leadId: { in: leadIds }, doneAt: null, OR: [{ text: { startsWith: "Открыта группа" } }, { text: { startsWith: "Собирается группа" } }] },
      data: { doneAt: now, result: `Записан(а) в «${group.name}»` },
    });
  }
  for (const leadId of leadIds) {
    await tx.leadEvent.create({ data: { leadId, kind: "FIELD", authorId: o.authorId, text: `${current ? `Переведён(а) из «${current.group.name}» в` : "Записан(а) в"} «${group.name}»: ${when}` } });
  }

  const moved = current ? ` Переведён(а) из «${current.group.name}».` : "";
  const ahead = future.reduce((n, l) => n + minutesBetween(l.startsAt, l.endsAt), 0);
  const short = ahead > available ? ` Внимание: оплачено ${fmtHours(available)}, а в группе впереди ${fmtHours(ahead)}.` : "";
  // A seat is taken with a debt still open: nothing is blocked, but the promised day has to fit the start of the group.
  const startDay = todayLocal(group.firstLessonAt);
  const owing = courses.map((s) => ({ due: orderState(s).due, dueDay: s.dueDay })).filter((s) => s.due > 0);
  const debt = owing.reduce((n, s) => n + s.due, 0);
  const late = owing.some((s) => !s.dueDay || s.dueDay > startDay);
  const owes = debt > 0
    ? ` Долг ${fmtMoney(debt)}: ${startDay <= todayLocal() ? "группа уже идёт — договоритесь об оплате" : late ? `доплата нужна до начала группы (${fmtDate(group.firstLessonAt)}) — перенесите день доплаты в заказе` : `обещал доплатить до начала группы (${fmtDate(group.firstLessonAt)})`}.`
    : "";
  return { message: `${group.name}: записан(а) ${student.name}.${moved}${short}${owes}`, leadIds, groupId: group.id };
}
