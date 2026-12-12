"use client";

/**
 * Small confirmations at the bottom of the screen: what just happened and, for a few seconds,
 * a way to take it back. One list for the whole app; call toast() from anywhere in the browser.
 */
import { Undo2, X } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";

type UndoResult = { error?: string; text?: string } | void;
interface ToastItem {
  id: number;
  text: string;
  tone: "ok" | "error";
  ms: number;
  undo?: () => Promise<UndoResult>;
}

let items: ToastItem[] = [];
let seq = 0;
const listeners = new Set<() => void>();
const publish = () => listeners.forEach((fn) => fn());

/** Shows a confirmation; with `undo`, it carries an «Отменить» button for as long as it is on screen. */
export function toast(text: string, o: { tone?: "ok" | "error"; ms?: number; undo?: () => Promise<UndoResult> } = {}) {
  const tone = o.tone ?? "ok";
  items = [...items.slice(-2), { id: ++seq, text, tone, ms: o.ms ?? (tone === "error" ? 7000 : 5000), undo: o.undo }];
  publish();
}

const dismiss = (id: number) => {
  items = items.filter((t) => t.id !== id);
  publish();
};

const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};
const none: ToastItem[] = [];

export function Toaster() {
  const list = useSyncExternalStore(subscribe, () => items, () => none);
  if (list.length === 0) return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 top-3 z-[300] flex flex-col items-center gap-2 px-4" aria-live="polite">
      {list.map((t) => <Item key={t.id} t={t} />)}
    </div>
  );
}

function Item({ t }: { t: ToastItem }) {
  const [paused, setPaused] = useState(false);
  const [busy, setBusy] = useState(false);
  const left = useRef(t.ms);
  // The countdown stops while the pointer rests on the toast, so «Отменить» is never snatched away.
  useEffect(() => {
    if (paused || busy) return;
    const started = Date.now();
    const timer = setTimeout(() => dismiss(t.id), left.current);
    return () => {
      clearTimeout(timer);
      left.current = Math.max(800, left.current - (Date.now() - started));
    };
  }, [paused, busy, t.id]);

  const undo = async () => {
    if (!t.undo || busy) return;
    setBusy(true);
    try {
      const r = await t.undo();
      dismiss(t.id);
      if (r?.error) toast(r.error, { tone: "error" });
      else toast(r?.text ?? "Отменено");
    } catch {
      dismiss(t.id);
      toast("Не получилось отменить — нет связи с сервером", { tone: "error" });
    }
  };

  return (
    <div
      role="status"
      onPointerEnter={() => setPaused(true)}
      onPointerLeave={() => setPaused(false)}
      className={`jb-toast pointer-events-auto relative flex max-w-[min(92vw,34rem)] items-center gap-3 overflow-hidden rounded-xl py-2.5 pl-4 pr-2 text-sm font-medium shadow-lg shadow-black/20 ${t.tone === "error" ? "bg-red-600 text-white" : "bg-gray-900 text-white"}`}
    >
      <span className="min-w-0 break-words">{t.text}</span>
      {t.undo && (
        <button type="button" onClick={() => void undo()} disabled={busy} className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-white/15 px-2.5 py-1 text-xs font-semibold hover:bg-white/25 disabled:opacity-60">
          <Undo2 size={13} /> {busy ? "Отменяем…" : "Отменить"}
        </button>
      )}
      <button type="button" onClick={() => dismiss(t.id)} aria-label="Закрыть" className="shrink-0 rounded-md p-1 opacity-60 hover:opacity-100"><X size={14} /></button>
      <span className="jb-toast-bar absolute inset-x-0 bottom-0 h-0.5 origin-left bg-white/50" style={{ animationDuration: `${t.ms}ms`, animationPlayState: paused || busy ? "paused" : "running" }} />
    </div>
  );
}
