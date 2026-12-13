// The universal WhatsApp Business template of the connected channel, looked up at Wazzup and remembered for a while.
import { pickUniversal } from "./rules";
import { getSettings } from "./settings";
import { listTemplates } from "./wazzup";

const FRESH_MS = 10 * 60_000;
const RETRY_MS = 60_000;

type Found = { guid: string; title: string } | null;
const g = globalThis as unknown as { crmTemplate?: { key: string; at: number; ok: boolean; value: Found } };

/**
 * The template that carries a free text to a client who has not written in the last 24 hours.
 * Null when Wazzup is not connected, the channel has no approved universal template, or Wazzup cannot be asked right now.
 */
export async function universalTemplate(): Promise<Found> {
  const { apiKey, channelId } = await getSettings();
  if (!apiKey || !channelId) return null;
  const key = `${channelId}:${apiKey.slice(-6)}`;
  const c = g.crmTemplate;
  if (c && c.key === key && Date.now() - c.at < (c.ok ? FRESH_MS : RETRY_MS)) return c.value;
  try {
    const list = await listTemplates(apiKey);
    const t = pickUniversal(Array.isArray(list) ? list : [], channelId);
    const value = t ? { guid: t.templateGuid, title: t.title ?? "Универсальный шаблон" } : null;
    g.crmTemplate = { key, at: Date.now(), ok: true, value };
    return value;
  } catch (e) {
    console.error("[crm] templates lookup failed", e);
    // Keep the last known answer through a short outage.
    const value = c && c.key === key ? c.value : null;
    g.crmTemplate = { key, at: Date.now(), ok: false, value };
    return value;
  }
}
