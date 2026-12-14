"use server";

import { unstable_rethrow } from "next/navigation";
import { refresh } from "next/cache";
import { prisma } from "@/lib/prisma";
import { AccessError, requireRole } from "@/lib/lms/access";
import { UserError } from "@/lib/lms/errors";
import { ownShiftWindow, SHIFT_MIN_LENGTH, SHIFT_STEP } from "@/lib/lms/pay";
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

/** Pay terms from a day on. Saving the same day again replaces that version. */
export const savePayTerms = formAction(async (fd) => {
  await requireRole("ADMIN");
  const userId = req(fd, "userId", "Сотрудник");
  const user = await prisma.user.findFirst({ where: { id: userId, role: { in: ["BRANCH_MANAGER", "SALES"] } }, select: { id: true } });
  if (!user) throw new UserError("Сотрудник не найден");
  const fromDay = date(fd, "fromDay", "Действуют с");
  if (fromDay < "2020-01-01") throw new UserError("«Действуют с»: неверная дата");
  const pct = Number(str(fd, "commission").replace(",", ".") || "0");
  if (!Number.isFinite(pct) || pct < 0 || pct > 100) throw new UserError("«Процент с продаж»: число от 0 до 100");
  const weekPlan = money(fd, "weekPlan", "План недели");
  const weekBonus = money(fd, "weekBonus", "Бонус за неделю");
  const monthPlan = money(fd, "monthPlan", "План месяца");
  const monthBonus = money(fd, "monthBonus", "Бонус за месяц");
  if (weekBonus > 0 && weekPlan === 0) throw new UserError("Бонус за неделю задан без плана недели");
  if (monthBonus > 0 && monthPlan === 0) throw new UserError("Бонус за месяц задан без плана месяца");
  const data = { commissionBp: Math.round(pct * 100), shiftRate: money(fd, "shiftRate", "Ставка за час смены"), weekPlan, weekBonus, monthPlan, monthBonus };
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
