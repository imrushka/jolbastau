"use client";

import { useSyncExternalStore } from "react";
import { Moon, Sun } from "lucide-react";

const listeners = new Set<() => void>();
const read = () => (document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light");
const subscribe = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };

/** Light / dark switch. The choice is kept in this browser; an inline script in the root layout applies it before paint. */
export function ThemeToggle({ compact = false }: { compact?: boolean }) {
  const theme = useSyncExternalStore(subscribe, read, () => "light");
  const toggle = () => {
    const next = theme === "dark" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", next);
    try { localStorage.setItem("theme", next); } catch { /* private mode: the choice lasts until reload */ }
    listeners.forEach((fn) => fn());
  };
  const Icon = theme === "dark" ? Sun : Moon;
  return (
    <button type="button" onClick={toggle} title="Сменить тему" className={`inline-flex items-center gap-1.5 rounded-lg text-xs text-gray-500 hover:text-gray-900 ${compact ? "p-1" : "mt-3"}`}>
      <Icon size={14} strokeWidth={1.8} />
      <span suppressHydrationWarning>{compact ? "" : theme === "dark" ? "Светлая тема" : "Тёмная тема"}</span>
    </button>
  );
}
