"use server";

import { randomBytes, randomUUID } from "node:crypto";
import { refresh } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/lms/access";
import { emit } from "@/lib/crm/bus";
import { processPayload } from "@/lib/crm/inbound";
import { getSettings, setSettings, siteUrl } from "@/lib/crm/settings";
import { listChannels, setWebhooks, upsertUsers, WazzupError } from "@/lib/crm/wazzup";
import { formAction, opt, req, str, UserError } from "./util";

const WHATSAPP = new Set(["wapi", "whatsapp"]);

function explain(e: unknown): never {
  if (e instanceof WazzupError) {
    if (e.status === 401) throw new UserError("Wazzup не принял ключ. Скопируйте его заново из кабинета Wazzup.");
    if (e.code === "testPostNotPassed" || /test/i.test(e.code)) throw new UserError("Wazzup не смог достучаться до нашего сайта. Попробуйте ещё раз через минуту.");
    throw new UserError(`Wazzup ответил ошибкой: ${e.message}`);
  }
  throw new UserError("Нет связи с Wazzup. Попробуйте ещё раз.");
}

/** Saves the API key, picks the WhatsApp channel and tells Wazzup where to deliver messages. */
export const connectWazzup = formAction(async (fd) => {
  await requireRole("ADMIN");
  const current = await getSettings();
  const apiKey = str(fd, "apiKey") || current.apiKey;
  if (!apiKey) throw new UserError("Вставьте API-ключ из кабинета Wazzup");

  const channels = (await listChannels(apiKey).catch(explain)).filter((c) => WHATSAPP.has(c.transport));
  if (channels.length === 0) throw new UserError("В этом аккаунте Wazzup нет канала WhatsApp");
  const wanted = opt(fd, "channelId");
  const channel = channels.find((c) => c.channelId === wanted) ?? (channels.length === 1 ? channels[0] : null);
  if (!channel) {
    await setSettings({ apiKey });
    refresh();
    return { message: "Ключ принят. В аккаунте несколько номеров WhatsApp — выберите нужный ниже и нажмите «Подключить» ещё раз." };
  }

  // The secret must be stored before Wazzup sends its test request to the address.
  const webhookSecret = current.webhookSecret ?? randomBytes(24).toString("hex");
  await setSettings({ apiKey, webhookSecret, channelId: channel.channelId, channelPhone: channel.plainId, channelState: channel.state });
  await setWebhooks(apiKey, `${siteUrl()}/api/wazzup/webhook?key=${webhookSecret}`).catch(explain);
  await setSettings({ connectedAt: new Date().toISOString() });

  // Optional: lets Wazzup show who wrote a message. Not available with a Sidecar key — fine to skip.
  const staff = await prisma.user.findMany({ where: { role: { in: ["ADMIN", "BRANCH_MANAGER", "SALES"] } }, select: { id: true, name: true, email: true } });
  await upsertUsers(apiKey, staff.map((u) => ({ id: u.id, name: (u.name ?? u.email ?? "Сотрудник").slice(0, 150) }))).catch(() => {});

  emit({ kind: "settings" });
  refresh();
  return { message: `Подключено: WhatsApp +${channel.plainId}. Новые сообщения теперь приходят сюда.` };
});

export const disconnectWazzup = formAction(async () => {
  await requireRole("ADMIN");
  await setSettings({ apiKey: null, channelId: null, channelPhone: null, channelState: null, connectedAt: null });
  emit({ kind: "settings" });
  refresh();
  return { message: "Отключено. Сообщения больше не принимаются и не отправляются." };
});

/** A pretend client message, to try the section out before (or without) Wazzup. */
export const simulateInbound = formAction(async (fd) => {
  await requireRole("ADMIN");
  const { channelId } = await getSettings();
  await processPayload({
    messages: [{
      messageId: randomUUID(), channelId: channelId ?? undefined, chatType: "whatsapp", chatId: "77000000001", type: "text", isEcho: false, status: "inbound",
      dateTime: new Date().toISOString(), text: str(fd, "text") || "Здравствуйте! Сколько стоит обучение?", contact: { name: "Тестовый клиент" },
    }],
  }, channelId);
  refresh();
  return { message: "Тестовое сообщение пришло — откройте «Воронку» или «Чаты». Ответ на него в WhatsApp не уйдёт: номер ненастоящий." };
});

const COLORS = ["#99ccff", "#ffff99", "#ffcc66", "#ffcccc", "#ccff66", "#98cbff", "#d6eaff", "#ffdbdb", "#e6e8ea", "#c1e0ff", "#deff81", "#ffc8c8", "#eb93ff", "#87f2c0"];
const color = (fd: FormData, fallback: string) => {
  const c = str(fd, "color");
  return /^#[0-9a-f]{6}$/i.test(c) ? c : fallback;
};

function changed() {
  emit({ kind: "settings" });
  emit({ kind: "lead" });
  refresh();
}

/** New stages go to the end of the working part of the funnel, before «Успешно реализовано». */
export const addStage = formAction(async (fd) => {
  await requireRole("ADMIN");
  const name = req(fd, "name", "Название этапа");
  await prisma.$transaction(async (tx) => {
    const stages = await tx.leadStage.findMany({ orderBy: { position: "asc" } });
    const firstClosed = stages.findIndex((s) => s.kind === "WON" || s.kind === "LOST");
    const at = firstClosed === -1 ? stages.length : firstClosed;
    for (const s of stages.slice(at).reverse()) await tx.leadStage.update({ where: { id: s.id }, data: { position: s.position + 1 } });
    await tx.leadStage.create({ data: { name, color: color(fd, COLORS[stages.length % COLORS.length]), position: at === 0 ? 0 : stages[at - 1].position + 1, kind: "OPEN" } });
  });
  changed();
  return null;
});

export const updateStage = formAction(async (fd) => {
  await requireRole("ADMIN");
  const id = req(fd, "id", "id");
  const stage = await prisma.leadStage.findUniqueOrThrow({ where: { id } });
  await prisma.leadStage.update({ where: { id }, data: { name: req(fd, "name", "Название этапа"), color: color(fd, stage.color) } });
  changed();
  return null;
});

/** Swap with the neighbour. Only working stages move; «Неразобранное» stays first, closed stages stay last. */
export const moveStage = formAction(async (fd) => {
  await requireRole("ADMIN");
  const id = req(fd, "id", "id");
  const dir = str(fd, "dir") === "up" ? -1 : 1;
  await prisma.$transaction(async (tx) => {
    const open = await tx.leadStage.findMany({ where: { kind: "OPEN" }, orderBy: { position: "asc" } });
    const i = open.findIndex((s) => s.id === id);
    const other = open[i + dir];
    if (i === -1 || !other) return;
    await tx.leadStage.update({ where: { id: open[i].id }, data: { position: other.position } });
    await tx.leadStage.update({ where: { id: other.id }, data: { position: open[i].position } });
  });
  changed();
  return null;
});

export const deleteStage = formAction(async (fd) => {
  await requireRole("ADMIN");
  const id = req(fd, "id", "id");
  const stage = await prisma.leadStage.findUniqueOrThrow({ where: { id }, include: { _count: { select: { leads: true } } } });
  if (stage.kind !== "OPEN") throw new UserError("Этот этап системный — его можно только переименовать");
  if (stage._count.leads > 0) throw new UserError(`На этапе «${stage.name}» ${stage._count.leads} сделок. Сначала перенесите их на другой этап.`);
  await prisma.leadStage.delete({ where: { id } });
  changed();
  return null;
});

export const addReason = formAction(async (fd) => {
  await requireRole("ADMIN");
  const last = await prisma.lossReason.aggregate({ _max: { position: true } });
  await prisma.lossReason.create({ data: { name: req(fd, "name", "Причина"), position: (last._max.position ?? -1) + 1 } });
  changed();
  return null;
});

export const updateReason = formAction(async (fd) => {
  await requireRole("ADMIN");
  await prisma.lossReason.update({ where: { id: req(fd, "id", "id") }, data: { name: req(fd, "name", "Причина") } });
  changed();
  return null;
});

/** A reason already used by deals is hidden from the list but kept in their history. */
export const deleteReason = formAction(async (fd) => {
  await requireRole("ADMIN");
  const id = req(fd, "id", "id");
  const used = await prisma.lead.count({ where: { lossReasonId: id } });
  if (used > 0) await prisma.lossReason.update({ where: { id }, data: { archived: true } });
  else await prisma.lossReason.delete({ where: { id } });
  changed();
  return null;
});
