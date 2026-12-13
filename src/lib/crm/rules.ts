// Pure rules of the message pipeline — no database, covered by crm.test.ts.

export type OutStatus = "QUEUED" | "SENT" | "DELIVERED" | "READ" | "FAILED";

const RANK: Record<string, number> = { QUEUED: 0, SENT: 1, DELIVERED: 2, READ: 3 };

/**
 * The status an outgoing message should have after a Wazzup status update.
 * Updates can arrive out of order, so progress never goes backwards
 * (a late "sent" does not undo "read").
 */
export function nextStatus(current: OutStatus, incoming: string): OutStatus {
  const s = incoming.toLowerCase();
  if (s === "error") return "FAILED";
  const to = s === "sent" ? "SENT" : s === "delivered" ? "DELIVERED" : s === "read" ? "READ" : null;
  if (!to) return current; // "edited", "inbound", unknown
  if (current === "FAILED") return to; // it got through after all
  return RANK[to] > RANK[current] ? to : current;
}

/** Wazzup ignores a repeated crmMessageId for 60 s; we stop blind retries well inside that. */
export const AMBIGUOUS_RETRY_MS = 45_000;
/** When Wazzup definitely did not get the message (no connection, rate limit) we keep trying longer. */
export const SAFE_RETRY_MS = 10 * 60_000;
const BACKOFF_MS = [2_000, 4_000, 8_000, 15_000, 15_000, 30_000, 60_000];

export type SendOutcome =
  | { kind: "ok"; wazzupId: string | null }
  | { kind: "rejected"; code: string; description: string } // Wazzup said no; retrying won't help
  | { kind: "notSent"; reason: string } // certainly did not reach Wazzup
  | { kind: "unknown"; reason: string }; // may or may not have reached Wazzup

export type RetryDecision = { retryAt: Date; ambiguousAt: Date | null } | { fail: string };

/** After a failed attempt: retry (when?) or give up loudly. */
export function decideRetry(o: { outcome: Extract<SendOutcome, { kind: "notSent" | "unknown" }>; attempts: number; createdAt: Date; ambiguousAt: Date | null; now: Date }): RetryDecision {
  const { outcome, attempts, createdAt, now } = o;
  const ambiguousAt = o.ambiguousAt ?? (outcome.kind === "unknown" ? now : null);
  const delay = BACKOFF_MS[Math.min(attempts - 1, BACKOFF_MS.length - 1)] ?? BACKOFF_MS[0];
  const retryAt = new Date(now.getTime() + delay);
  if (ambiguousAt) {
    // A retry after the 60 s window could deliver the message twice.
    if (retryAt.getTime() - ambiguousAt.getTime() > AMBIGUOUS_RETRY_MS) return { fail: outcome.reason };
  } else if (retryAt.getTime() - createdAt.getTime() > SAFE_RETRY_MS) {
    return { fail: outcome.reason };
  }
  return { retryAt, ambiguousAt };
}

/** WhatsApp Business: free-form messages only within 24 h of the client's last message. */
export function windowOpen(lastInboundAt: Date | null | undefined, now: Date): boolean {
  return !!lastInboundAt && now.getTime() - lastInboundAt.getTime() < 24 * 3600_000;
}

/** Longest text a universal template carries: Meta allows 1024 characters for the whole body, filler included. */
export const TEMPLATE_TEXT_MAX = 1000;

/** What one template message outside the 24-hour window costs the school, in tenge (shown to the manager). */
export const TEMPLATE_PRICE_TG = 55;

/** A template variable is one paragraph: no line breaks, tabs or runs of spaces. */
export function templateText(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

export interface WabaTemplate {
  templateGuid: string;
  title?: string | null;
  status?: string | null;
  channels?: string[] | null;
  isTrickyTemplate?: boolean | null;
  order?: number | null;
  components?: { type?: string | null; text?: string | null; format?: string | null; buttons?: unknown[] | null }[] | null;
}

// Invisible characters Wazzup pads its universal templates with (Meta refuses a body that is only a variable).
const FILLER = /[\s\u3164\u115F\u1160\uFFA0\u2800\u200B-\u200D\u00A0.]/g;

/**
 * Wazzup's «универсальный шаблон» for a channel: an approved template whose whole body is one variable,
 * so any text can open a conversation outside the 24-hour window. Null when there is none.
 */
export function pickUniversal(list: WabaTemplate[], channelId: string): WabaTemplate | null {
  const fits = list.filter((t) => {
    if (!t.templateGuid || (t.status ?? "").toLowerCase() !== "approved") return false;
    if (t.channels?.length && !t.channels.includes(channelId)) return false;
    const parts = t.components ?? [];
    const body = parts.find((c) => c.type === "BODY");
    if (!body?.text || (body.text.match(/\{\{\d+\}\}/g) ?? []).length !== 1) return false;
    if (body.text.replace("{{1}}", "").replace(FILLER, "") !== "") return false;
    // Nothing else may need a value or a file from us.
    return parts.every((c) => c.type === "BODY" || (c.type === "FOOTER" && !/\{\{/.test(c.text ?? "")) || (c.type === "HEADER" && (c.format ?? "TEXT") === "TEXT" && !/\{\{/.test(c.text ?? "")));
  });
  fits.sort((a, b) => Number(!!b.isTrickyTemplate) - Number(!!a.isTrickyTemplate) || (a.order ?? 0) - (b.order ?? 0));
  return fits[0] ?? null;
}

/** Short one-line preview of a message for chat lists and cards. */
export function preview(m: { type: string; text?: string | null; fileName?: string | null; isDeleted?: boolean }): string {
  if (m.isDeleted) return "Сообщение удалено";
  const t = (m.text ?? "").replace(/\s+/g, " ").trim();
  if (t) return t.slice(0, 140);
  const label: Record<string, string> = {
    image: "📷 Фото", audio: "🎤 Аудио", video: "🎬 Видео", document: "📎 Файл", vcard: "👤 Контакт",
    geo: "📍 Геолокация", missing_call: "📞 Пропущенный звонок", wapi_template: "Шаблон", unsupported: "Неподдерживаемое сообщение",
  };
  return label[m.type] ?? (m.fileName ? `📎 ${m.fileName}` : "Сообщение");
}

const ERRORS: Record<string, string> = {
  BALANCE_IS_EMPTY: "Закончились деньги на балансе WhatsApp Business в Wazzup",
  CHANNEL_NOT_FOUND: "Канал WhatsApp не найден в Wazzup — проверьте настройки",
  CHANNEL_BLOCKED: "Канал WhatsApp выключен в Wazzup",
  CHANNEL_WAPI_REJECTED: "Канал WhatsApp Business заблокирован",
  CHANNEL_NO_MONEY: "Канал не оплачен в Wazzup",
  MESSAGE_CHANNEL_UNAVAILABLE: "Канал WhatsApp сейчас недоступен",
  CHANNEL_LIMIT_EXCEEDED: "Превышен лимит активных диалогов канала",
  MESSAGES_NOT_TEXT_FIRST: "На тарифе Wazzup «Inbox» нельзя писать первым",
  MESSAGES_IS_SPAM: "WhatsApp посчитал сообщение спамом",
  MESSAGE_DOWNLOAD_CONTENT_ERROR: "Wazzup не смог скачать файл",
  MESSAGE_WRONG_CONTENT_TYPE: "Этот тип файла не поддерживается",
  MESSAGES_CONTENT_SIZE_EXCEEDED: "Файл слишком большой",
  MESSAGES_CONTENT_SIZE_EXCEEDED_WABA: "Файл слишком большой для WhatsApp",
  MESSAGES_TOO_LONG_WABA: "Сообщение слишком длинное",
  MESSAGE_TEXT_TOO_LONG: "Сообщение слишком длинное",
  BAD_CONTACT: "Этого номера нет в WhatsApp",
  TEMPLATE_REJECTED: "WhatsApp не принял шаблон. Сообщение не доставлено — дождитесь, пока клиент напишет сам",
  MESSAGES_TOO_LONG_WABA_TEMPLATE: "Текст слишком длинный для шаблона WhatsApp",
  MESSAGES_TOO_LONG_WABA_HEADER: "Текст слишком длинный для шаблона WhatsApp",
  INVALID_MESSAGE_DATA: "Wazzup не принял сообщение: неверные данные",
  "24_HOURS_EXCEEDED": "Прошло больше 24 часов с последнего сообщения клиента — можно отправить только шаблон",
};

/** A human message for a Wazzup error code. */
export function errorText(code: string | null | undefined, description?: string | null): string {
  if (code && ERRORS[code]) return ERRORS[code];
  if (description && /24/.test(description)) return ERRORS["24_HOURS_EXCEEDED"];
  return description || code || "Не удалось отправить";
}
