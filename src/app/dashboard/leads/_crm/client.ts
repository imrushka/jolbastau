"use client";

import { useEffect, useRef, useState } from "react";
import type { StageDTO } from "@/lib/crm/dto";

/** Calls the CRM API; throws an Error with a message a manager can read. */
export async function api<T = { ok: true }>(url: string, init?: { method?: string; body?: unknown; form?: FormData }): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      method: init?.method ?? (init?.body !== undefined || init?.form ? "POST" : "GET"),
      headers: init?.body !== undefined ? { "Content-Type": "application/json" } : undefined,
      body: init?.form ?? (init?.body !== undefined ? JSON.stringify(init.body) : undefined),
      cache: "no-store",
    });
  } catch {
    throw new Error("Нет связи с сервером");
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const d = data as { error?: string; code?: string } | null;
    throw Object.assign(new Error(d?.error ?? `Ошибка ${res.status}`), { code: d?.code });
  }
  return data as T;
}

/** Deals whose chat this tab has just marked unread by hand: an open panel must not read them again until the deal is opened anew. */
export const keepUnread = new Set<string>();

export interface LiveEvent { kind: "message" | "lead" | "settings" | "resync"; contactId?: string; leadId?: string; inbound?: boolean }

// One connection per tab, shared by every component on the page.
const listeners = new Set<(e: LiveEvent) => void>();
let source: EventSource | null = null;
let retry: ReturnType<typeof setTimeout> | null = null;
let wasDown = false;

function connect() {
  if (source || listeners.size === 0) return;
  const es = new EventSource("/api/crm/events");
  source = es;
  es.onopen = () => {
    // Anything may have changed while we were offline: everyone re-fetches.
    if (wasDown) listeners.forEach((fn) => fn({ kind: "resync" }));
    wasDown = false;
  };
  es.onmessage = (m) => {
    try {
      const e = JSON.parse(m.data) as LiveEvent;
      listeners.forEach((fn) => fn(e));
    } catch { /* ignore a malformed line */ }
  };
  es.onerror = () => {
    wasDown = true;
    if (es.readyState === EventSource.CLOSED) {
      source = null;
      retry ??= setTimeout(() => { retry = null; connect(); }, 3000);
    }
  };
}

/** Subscribes to live CRM updates for as long as the component is mounted. */
export function useLive(handler: (e: LiveEvent) => void) {
  const ref = useRef(handler);
  useEffect(() => { ref.current = handler; });
  useEffect(() => {
    const fn = (e: LiveEvent) => ref.current(e);
    listeners.add(fn);
    connect();
    // Belt and braces: re-sync when the tab comes back to the foreground.
    const onVisible = () => { if (document.visibilityState === "visible") fn({ kind: "resync" }); };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      listeners.delete(fn);
      document.removeEventListener("visibilitychange", onVisible);
      if (listeners.size === 0) { source?.close(); source = null; }
    };
  }, []);
}

export interface Meta {
  stages: StageDTO[];
  reasons: { id: string; name: string }[];
  users: { id: string; name: string }[];
  me: { id: string; name: string };
  /** The viewer may open the settings and the statistics, and delete deals. */
  admin: boolean;
  connected: boolean;
  /** The channel has an approved universal template: a text reaches a client who has been silent for 24 hours. */
  template: boolean;
}

let metaCache: Meta | null = null;
let metaPromise: Promise<Meta> | null = null;

export function loadMeta(force = false): Promise<Meta> {
  if (force) metaPromise = null;
  return (metaPromise ??= api<Meta>("/api/crm/meta").then((m) => (metaCache = m)).catch((e) => { metaPromise = null; throw e; }));
}

export function useMeta(): Meta | null {
  const [meta, setMeta] = useState<Meta | null>(metaCache);
  useEffect(() => {
    let alive = true;
    loadMeta().then((m) => alive && setMeta(m)).catch(() => {});
    return () => { alive = false; };
  }, []);
  useLive((e) => {
    if (e.kind === "settings" || e.kind === "resync") loadMeta(true).then(setMeta).catch(() => {});
  });
  return meta;
}

const TZ = "Asia/Almaty";
const timeFmt = new Intl.DateTimeFormat("ru-RU", { timeZone: TZ, hour: "2-digit", minute: "2-digit" });
const dayKeyFmt = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" });
const dayFmt = new Intl.DateTimeFormat("ru-RU", { timeZone: TZ, day: "numeric", month: "long" });
const dayYearFmt = new Intl.DateTimeFormat("ru-RU", { timeZone: TZ, day: "numeric", month: "long", year: "numeric" });
const shortFmt = new Intl.DateTimeFormat("ru-RU", { timeZone: TZ, day: "2-digit", month: "2-digit" });

export const fmtTime = (iso: string) => timeFmt.format(new Date(iso));
export const dayKey = (d: string | Date) => dayKeyFmt.format(typeof d === "string" ? new Date(d) : d);

export function fmtDay(iso: string): string {
  const key = dayKey(iso);
  const now = new Date();
  if (key === dayKey(now)) return "Сегодня";
  if (key === dayKey(new Date(now.getTime() - 86400_000))) return "Вчера";
  return key.slice(0, 4) === dayKey(now).slice(0, 4) ? dayFmt.format(new Date(iso)) : dayYearFmt.format(new Date(iso));
}

/** Compact stamp for lists: time today, «вчера», otherwise the date. */
export function fmtShort(iso: string | null): string {
  if (!iso) return "";
  const key = dayKey(iso);
  const now = new Date();
  if (key === dayKey(now)) return fmtTime(iso);
  if (key === dayKey(new Date(now.getTime() - 86400_000))) return "вчера";
  return shortFmt.format(new Date(iso));
}

export const fmtDateTime = (iso: string) => `${fmtDay(iso).toLowerCase()}, ${fmtTime(iso)}`;
export const money = (n: number) => `${n.toLocaleString("ru-RU")} ₸`;

export function fmtPhone(digits: string | null): string {
  if (!digits) return "";
  const m = /^7(\d{3})(\d{3})(\d{2})(\d{2})$/.exec(digits);
  return m ? `+7 ${m[1]} ${m[2]} ${m[3]} ${m[4]}` : `+${digits}`;
}

/** Message ids are made in the browser so a repeated request can never create a duplicate. */
export const newId = () => crypto.randomUUID().replace(/-/g, "");

let audio: AudioContext | null = null;
let lastDing = 0;

function audioCtx(): AudioContext | null {
  try {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    audio ??= new Ctx();
    // Browsers keep sound off until the first click or key press on the page.
    if (audio.state === "suspended") void audio.resume().catch(() => {});
    return audio;
  } catch {
    return null;
  }
}

if (typeof window !== "undefined") {
  const unlock = () => void audioCtx();
  window.addEventListener("pointerdown", unlock, { passive: true });
  window.addEventListener("keydown", unlock, { passive: true });
}

/** The "new message" sound: one short, soft pop — a pure tone that drops in pitch and is gone in a tenth of a second. */
export function ding() {
  const ctx = audioCtx();
  if (!ctx) return;
  const nowMs = Date.now();
  if (nowMs - lastDing < 1500) return; // a burst of messages pops once
  lastDing = nowMs;
  try {
    const at = ctx.currentTime + 0.02;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    // The low-pass filter keeps the start of the sound round instead of clicky.
    const soft = ctx.createBiquadFilter();
    soft.type = "lowpass";
    soft.frequency.value = 900;
    osc.type = "sine";
    osc.frequency.setValueAtTime(520, at);
    osc.frequency.exponentialRampToValueAtTime(210, at + 0.09);
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(0.55, at + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0005, at + 0.13);
    gain.gain.linearRampToValueAtTime(0, at + 0.15);
    osc.connect(gain).connect(soft).connect(ctx.destination);
    osc.start(at);
    osc.stop(at + 0.17);
  } catch { /* no sound is fine */ }
}

/** The current time for rendering ("overdue", "24 hours passed"), refreshed every half minute. */
export function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);
  return now;
}
