"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Mail, MailOpen } from "lucide-react";
import { toast } from "../../_ui/toast";
import { api, keepUnread } from "./client";

interface Target { contactId: string; leadId: string | null; unread: number; name: string }
interface At extends Target { x: number; y: number }

/**
 * The right-click menu of a deal card or a chat row: mark the chat unread (to come back to it, or to
 * point the manager at it) or read. Returns the handler for `onContextMenu` and the menu to render.
 */
export function useReadMenu(): [(e: React.MouseEvent, t: Target) => void, React.ReactNode] {
  const [at, setAt] = useState<At | null>(null);
  const open = useCallback((e: React.MouseEvent, t: Target) => {
    e.preventDefault();
    setAt({ ...t, x: e.clientX, y: e.clientY });
  }, []);
  return [open, at ? <Menu key={`${at.contactId}:${at.x}:${at.y}`} at={at} onClose={() => setAt(null)} /> : null];
}

function Menu({ at, onClose }: { at: At; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: at.x, top: at.y });

  // Keep the menu inside the window.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const b = el.getBoundingClientRect();
    const left = Math.max(8, Math.min(at.x, window.innerWidth - b.width - 8));
    const top = Math.max(8, Math.min(at.y, window.innerHeight - b.height - 8));
    if (left !== at.x || top !== at.y) setPos({ left, top });
    el.querySelector("button")?.focus();
  }, [at.x, at.y]);

  useEffect(() => {
    const away = (e: Event) => { if (!ref.current?.contains(e.target as Node)) onClose(); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); onClose(); } };
    window.addEventListener("pointerdown", away, true);
    window.addEventListener("scroll", onClose, true);
    window.addEventListener("resize", onClose);
    window.addEventListener("keydown", key, true);
    return () => {
      window.removeEventListener("pointerdown", away, true);
      window.removeEventListener("scroll", onClose, true);
      window.removeEventListener("resize", onClose);
      window.removeEventListener("keydown", key, true);
    };
  }, [onClose]);

  const set = async (unread: boolean) => {
    onClose();
    try {
      if (unread) {
        // If this chat is open right now, it must not be read again the moment the mark arrives.
        if (at.leadId) keepUnread.add(at.leadId);
        await api(`/api/crm/chats/${at.contactId}/unread`, { method: "POST" });
        toast(`${at.name}: отмечено непрочитанным`, { undo: async () => { if (at.leadId) keepUnread.delete(at.leadId); await api(`/api/crm/chats/${at.contactId}/read?force=1`, { method: "POST" }); } });
      } else {
        if (at.leadId) keepUnread.delete(at.leadId);
        await api(`/api/crm/chats/${at.contactId}/read?force=1`, { method: "POST" });
        toast(`${at.name}: отмечено прочитанным`);
      }
    } catch (e) {
      toast((e as Error).message, { tone: "error" });
    }
  };

  const item = "flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-sm text-gray-800 outline-none hover:bg-gray-100 focus-visible:bg-gray-100";
  return (
    <div ref={ref} role="menu" data-popover-open style={pos} className="fixed z-[70] min-w-56 rounded-xl bg-white p-1 shadow-xl ring-1 ring-gray-200" onContextMenu={(e) => e.preventDefault()}>
      {at.unread > 0 ? (
        <button type="button" role="menuitem" className={item} onClick={() => void set(false)}><MailOpen size={15} className="text-gray-500" /> Отметить прочитанным</button>
      ) : (
        <button type="button" role="menuitem" className={item} onClick={() => void set(true)}><Mail size={15} className="text-emerald-600" /> Отметить непрочитанным</button>
      )}
    </div>
  );
}
