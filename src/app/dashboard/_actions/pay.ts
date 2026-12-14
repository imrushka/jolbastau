"use server";

import { unstable_rethrow } from "next/navigation";
import { refresh } from "next/cache";
import { prisma } from "@/lib/prisma";
import { AccessError, requireRole } from "@/lib/lms/access";
import { UserError } from "@/lib/lms/errors";
import { isMonthKey, isWeekKey, ownShiftWindow, SHIFT_MIN_LENGTH, SHIFT_STEP } from "@/lib/lms/pay";
import { todayLocal } from "@/lib/lms/time";
import { date, formAction, req, str } from "./util";

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * A day of work at the branch: from–to, or `null` to take the day off the sheet.
 * People fill in their own recent days; the administrator can correct anyone's, any day up to today.
 */
export async function setShift(input: { userId: string; day: string; fromMin: number | null; toMin: number | null }): Promise<{ error?: string }> {
  try {
    const viewer = await requireRole("ADMIN", "BRANCH_MANAGER", "SALES");
    const { userId, day } = input;
    if (!DAY.test(day) || Number.isNaN(Date.parse(`${day}T00:00:00Z`))) throw new UserError("Неверная дата");
    const today = todayLocal();
    if (day > today) throw new UserError("Этот день ещё не наступил — смену отмечают по факту");
    if (viewer.role !== "ADMIN") {
      if (userId !== viewer.id) throw new AccessError("Свои смены каждый отмечает сам");
      if (day < ownShiftWindow(today).from) throw new UserError("Этот день уже закрыт — исправить его может администратор");
    } else if (!(await prisma.user.findFirst({ where: { id: userId, role: { in: ["BRANCH_MANAGER", "SALES"] } }, select: { id: true } }))) {
      throw new UserError("Сотрудник не найден");
    }

    if (input.fromMin === null || input.toMin === null) {
      await prisma.shift.deleteMany({ where: { userId, day } });
    } else {
      const { fromMin, toMin } = input;
      const ok = Number.isInteger(fromMin) && Number.isInteger(toMin) && fromMin >= 0 && toMin <= 24 * 60 && fromMin % SHIFT_STEP === 0 && toMin % SHIFT_STEP === 0;
      if (!ok || toMin - fromMin < SHIFT_MIN_LENGTH) throw new UserError("Смена: укажите время начала и конца, не короче получаса");
      await prisma.shift.upsert({
        where: { userId_day: { userId, day } },
        create: { userId, day, fromMin, toMin, editedById: viewer.id },
        update: { fromMin, toMin, editedById: viewer.id },
      });
    }
    refresh();
    return {};
  } catch (e) {
    unstable_rethrow(e);
    if (e instanceof UserError || e instanceof AccessError) return { error: e.message };
    console.error(e);
    return { error: "Не удалось сохранить смену. Попробуйте ещё раз." };
  }
}

function money(fd: FormData, key: string, label: string): number {
  const raw = str(fd, key).replace(/[\s ]/g, "");
  if (raw === "") return 0;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 0 || n > 1_000_000_000) throw new UserError(`«${label}»: введите сумму в тенге, целым числом`);
  return n;
}

const user = async (fd: FormData) => {
  const userId = req(fd, "userId", "Сотрудник");
  if (!(await prisma.user.findFirst({ where: { id: userId, role: { in: ["BRANCH_MANAGER", "SALES"] } }, select: { id: true } }))) throw new UserError("Сотрудник не найден");
  return userId;
};

function percent(fd: FormData, key: string, label: string): number {
  const pct = Number(str(fd, key).replace(",", ".") || "0");
  if (!Number.isFinite(pct) || pct < 0 || pct > 100) throw new UserError(`«${label}»: число от 0 до 100`);
  return Math.round(pct * 100);
}

/** Pay terms from a day on: the share of sales and the salary for shifts. Saving the same day again replaces that version. */
export const savePayTerms = formAction(async (fd) => {
  await requireRole("ADMIN");
  const userId = await user(fd);
  const fromDay = date(fd, "fromDay", "Действуют с");
  if (fromDay < "2020-01-01") throw new UserError("«Действуют с»: неверная дата");
  const salary = money(fd, "salary", "Оклад за месяц смен");
  const hours = Number(str(fd, "normHours").replace(",", ".") || "12");
  const normMinutes = Math.round(hours * 60);
  if (!Number.isFinite(hours) || normMinutes < 30 || normMinutes > 24 * 60) throw new UserError("«Часов в смене»: от получаса до 24");
  const normDays = [...new Set(fd.getAll("normDays").map((v) => Number(v)))].filter((n) => Number.isInteger(n) && n >= 1 && n <= 7).sort();
  if (salary > 0 && normDays.length === 0) throw new UserError("Отметьте дни недели, за которые платится оклад");
  const data = { commissionBp: percent(fd, "commission", "Процент с продаж"), salary, normMinutes, normDays: normDays.length ? normDays : [1, 2, 3, 4, 5, 6] };
  await prisma.payTerms.upsert({ where: { userId_fromDay: { userId, fromDay } }, create: { userId, fromDay, ...data }, update: data });
  refresh();
  return { message: "Условия сохранены" };
});

export const deletePayTerms = formAction(async (fd) => {
  await requireRole("ADMIN");
  await prisma.payTerms.deleteMany({ where: { id: req(fd, "id", "id") } });
  refresh();
  return null;
});

/**
 * The plan of one week or one month, set by hand for that period only. An empty plan removes it:
 * a period without a plan has no bonus.
 */
export const savePayPlan = formAction(async (fd) => {
  await requireRole("ADMIN");
  const userId = await user(fd);
  const period = str(fd, "period");
  const month = isMonthKey(period);
  if (!month && !isWeekKey(period)) throw new UserError("Неверный период плана");
  const target = money(fd, "target", "План");
  const cashBonus = money(fd, "cashBonus", "Бонус");
  const raisedBp = month ? percent(fd, "raised", "Процент при выполнении плана") : 0;
  if (target === 0) {
    if (cashBonus > 0 || raisedBp > 0) throw new UserError("Бонус задан без плана — укажите, сколько нужно собрать");
    await prisma.payPlan.deleteMany({ where: { userId, period } });
    refresh();
    return { message: "План убран" };
  }
  const data = { target, cashBonus, raisedBp };
  await prisma.payPlan.upsert({ where: { userId_period: { userId, period } }, create: { userId, period, ...data }, update: data });
  refresh();
  return { message: "План сохранён" };
});

/** Money handed to the person for a week, or for the month's end. */
export const addPayout = formAction(async (fd) => {
  const viewer = await requireRole("ADMIN");
  const userId = await user(fd);
  const period = str(fd, "period");
  if (!isMonthKey(period) && !isWeekKey(period)) throw new UserError("Неверный период выплаты");
  const amount = money(fd, "amount", "Сумма");
  if (amount === 0) throw new UserError("Введите сумму выплаты");
  const paidDay = date(fd, "paidDay", "Дата выплаты");
  if (paidDay > todayLocal()) throw new UserError("Дата выплаты ещё не наступила");
  await prisma.payout.create({ data: { userId, period, amount, paidDay, note: str(fd, "note").slice(0, 200) || null, createdById: viewer.id } });
  refresh();
  return { message: "Выплата записана" };
});

export const deletePayout = formAction(async (fd) => {
  await requireRole("ADMIN");
  await prisma.payout.deleteMany({ where: { id: req(fd, "id", "id") } });
  refresh();
  return null;
});
