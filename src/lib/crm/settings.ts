import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { prisma } from "@/lib/prisma";

/** Everything the CRM remembers about the Wazzup connection. */
export interface CrmSettings {
  /** Wazzup API key (stored encrypted). */
  apiKey: string | null;
  /** Secret in the webhook address; requests without it are rejected. */
  webhookSecret: string | null;
  /** The WhatsApp channel we send from. */
  channelId: string | null;
  channelPhone: string | null;
  channelState: string | null;
  connectedAt: string | null;
}

const KEYS = ["apiKey", "webhookSecret", "channelId", "channelPhone", "channelState", "connectedAt"] as const;
type Key = (typeof KEYS)[number];

const g = globalThis as unknown as { crmSettings?: { at: number; value: CrmSettings } };

function cryptoKey(): Buffer {
  return createHash("sha256").update(`crm:${process.env.AUTH_SECRET ?? ""}`).digest();
}

function seal(plain: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", cryptoKey(), iv);
  const body = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return [iv, c.getAuthTag(), body].map((b) => b.toString("base64url")).join(".");
}

function open(sealed: string): string | null {
  try {
    const [iv, tag, body] = sealed.split(".").map((p) => Buffer.from(p, "base64url"));
    const d = createDecipheriv("aes-256-gcm", cryptoKey(), iv);
    d.setAuthTag(tag);
    return Buffer.concat([d.update(body), d.final()]).toString("utf8");
  } catch {
    return null;
  }
}

/** Cached for a few seconds: read on every send and every webhook. */
export async function getSettings(): Promise<CrmSettings> {
  if (g.crmSettings && Date.now() - g.crmSettings.at < 5_000) return g.crmSettings.value;
  const rows = await prisma.crmSetting.findMany();
  const map = new Map(rows.map((r) => [r.key, r.value]));
  const value = Object.fromEntries(KEYS.map((k) => [k, map.get(k) ?? null])) as unknown as CrmSettings;
  if (value.apiKey) value.apiKey = open(value.apiKey);
  g.crmSettings = { at: Date.now(), value };
  return value;
}

export async function setSettings(patch: Partial<Record<Key, string | null>>): Promise<void> {
  for (const [key, raw] of Object.entries(patch)) {
    if (raw == null) await prisma.crmSetting.deleteMany({ where: { key } });
    else {
      const value = key === "apiKey" ? seal(raw) : raw;
      await prisma.crmSetting.upsert({ where: { key }, create: { key, value }, update: { value } });
    }
  }
  g.crmSettings = undefined;
}

/** Public address of this site (webhooks and file links must be reachable by Wazzup). */
export function siteUrl(): string {
  return (process.env.AUTH_URL ?? "http://localhost:3000").replace(/\/+$/, "");
}
