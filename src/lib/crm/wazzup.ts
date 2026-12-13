// Thin client for the Wazzup API v3 (https://wazzup24.ru/help/api-ru/).
import type { SendOutcome, WabaTemplate } from "./rules";

const BASE = () => (process.env.WAZZUP_API_URL ?? "https://api.wazzup24.com").replace(/\/+$/, "");

/**
 * The sandbox copy of the site (SANDBOX=1) holds real clients' phone numbers, so it never talks to
 * Wazzup at all: every call is answered here and a "sent" message goes nowhere.
 */
export const SANDBOX = () => process.env.SANDBOX === "1";
const SANDBOX_CHANNEL = "sandbox";

function sandboxCall(method: string, path: string): unknown {
  if (path.startsWith("/v3/channels")) return [{ channelId: SANDBOX_CHANNEL, transport: "wapi", plainId: "70000000000", state: "active" }];
  if (path.startsWith("/v3/webhooks") && method === "GET") return { webhooksUri: `${(process.env.AUTH_URL ?? "").replace(/\/+$/, "")}/api/wazzup/webhook` };
  if (path.startsWith("/v3/templates")) {
    return [{ templateGuid: "sandbox-universal", title: "Универсальный шаблон (песочница)", status: "approved", channels: [SANDBOX_CHANNEL], isTrickyTemplate: true, components: [{ type: "BODY", text: "{{1}}" }] }];
  }
  if (path.startsWith("/v3/iframe")) throw new WazzupError(400, "SANDBOX", "В песочнице нет окна переписки Wazzup");
  return {};
}

export class WazzupError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
  }
}

async function call<T>(apiKey: string, method: string, path: string, body?: unknown): Promise<T> {
  if (SANDBOX()) return sandboxCall(method, path) as T;
  const res = await fetch(`${BASE()}${path}`, {
    method,
    headers: { Authorization: `Bearer ${apiKey}`, ...(body !== undefined ? { "Content-Type": "application/json" } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(20_000),
  });
  const text = await res.text();
  let json: unknown = null;
  try { json = text ? JSON.parse(text) : null; } catch { /* e.g. the literal "ok" */ }
  if (!res.ok) {
    const j = (json ?? {}) as { error?: string; description?: string };
    throw new WazzupError(res.status, j.error ?? `HTTP_${res.status}`, j.description ?? (text.slice(0, 200) || `HTTP ${res.status}`));
  }
  return json as T;
}

export interface WazzupChannel { channelId: string; transport: string; plainId: string; state: string }

export const listChannels = (apiKey: string) => call<WazzupChannel[]>(apiKey, "GET", "/v3/channels");

export const getWebhooks = (apiKey: string) => call<{ webhooksUri?: string }>(apiKey, "GET", "/v3/webhooks");

/** Wazzup immediately POSTs {test:true} to the address and requires a 200. */
export const setWebhooks = (apiKey: string, webhooksUri: string) =>
  call<unknown>(apiKey, "PATCH", "/v3/webhooks", {
    webhooksUri,
    subscriptions: { messagesAndStatuses: true, contactsAndDealsCreation: false, channelsUpdates: true, templateStatus: false },
  });

/** WhatsApp Business templates of the account, Wazzup's universal ones included. */
export const listTemplates = (apiKey: string) => call<WabaTemplate[]>(apiKey, "GET", "/v3/templates/whatsapp?limit=100");

export const upsertUsers = (apiKey: string, users: { id: string; name: string }[]) => call<unknown>(apiKey, "POST", "/v3/users", users);

/**
 * Link to Wazzup's own chat window for one client. Wazzup keeps its copy of the whole conversation,
 * including everything written before this CRM was connected, which no API hands over as data.
 */
export async function chatWindowUrl(apiKey: string, user: { id: string; name: string }, chat: { chatType: string; chatId: string; name: string; channelId?: string | null }): Promise<string> {
  const target = { chatType: chat.chatType, chatId: chat.chatId };
  const res = await call<{ url?: string; error?: { code?: string } }>(apiKey, "POST", "/v3/iframe", {
    user,
    scope: "card",
    filter: [{ ...target, name: chat.name }],
    activeChat: chat.channelId ? { channelId: chat.channelId, ...target } : target,
  });
  if (!res?.url) throw new WazzupError(502, res?.error?.code ?? "NO_URL", "Wazzup не выдал ссылку на окно переписки");
  return res.url;
}

export interface OutgoingMessage {
  channelId: string;
  chatType: string;
  chatId: string;
  /** Our message id: Wazzup refuses a second message with the same id for 60 s. */
  crmMessageId: string;
  text?: string;
  contentUri?: string;
  /** WhatsApp Business template (its guid) with the values of its variables, sent in place of `text`. */
  templateId?: string;
  templateValues?: string[];
}

const NOT_SENT_CODES = new Set(["ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN", "UND_ERR_CONNECT_TIMEOUT", "ENETUNREACH", "EHOSTUNREACH"]);

/**
 * Sends one message and classifies the result, never throws:
 * ok / rejected by Wazzup / certainly not sent / unknown (timeout, 5xx).
 */
export async function sendMessage(apiKey: string, m: OutgoingMessage): Promise<SendOutcome> {
  // Accepted and dropped: nothing leaves the sandbox.
  if (SANDBOX()) return { kind: "ok", wazzupId: `sandbox-${m.crmMessageId}` };
  let res: Response;
  try {
    res = await fetch(`${BASE()}/v3/message`, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify(m),
      signal: AbortSignal.timeout(15_000),
    });
  } catch (e) {
    const code = String((e as { cause?: { code?: string } })?.cause?.code ?? "");
    if (NOT_SENT_CODES.has(code)) return { kind: "notSent", reason: "Нет связи с Wazzup" };
    return { kind: "unknown", reason: "Wazzup не ответил вовремя" };
  }
  const text = await res.text().catch(() => "");
  let json: { messageId?: string; error?: string; description?: string } = {};
  try { json = text ? JSON.parse(text) : {}; } catch { /* keep {} */ }

  if (res.ok) return { kind: "ok", wazzupId: json.messageId ?? null };
  const code = (json.error ?? "").toString();
  // The same crmMessageId again: our earlier attempt did get through.
  if (/repeated_?crm_?message_?id/i.test(code)) return { kind: "ok", wazzupId: null };
  if (res.status === 429) return { kind: "notSent", reason: "Wazzup просит подождать (слишком много запросов)" };
  if (res.status >= 500) return { kind: "unknown", reason: `Ошибка на стороне Wazzup (${res.status})` };
  if (res.status === 401) return { kind: "rejected", code: "UNAUTHORIZED", description: "Wazzup не принял API-ключ — проверьте настройки" };
  return { kind: "rejected", code: code || `HTTP_${res.status}`, description: json.description ?? "" };
}
