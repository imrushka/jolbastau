"use client";

import { memo, useCallback, useEffect, useRef, useState } from "react";
import { AlertCircle, CheckCheck, Search } from "lucide-react";
import type { ChatRowDTO } from "@/lib/crm/dto";
import { api, ding, fmtPhone, fmtShort, useLive } from "./client";
import { useUrlParam } from "./Board";
import { LeadPanel, prefetchLead } from "./LeadPanel";
import { useReadMenu } from "./ReadMenu";
import { CrmBar } from "./Tabs";

/** Messenger view: every conversation on the left, the selected client's deal and chat on the right. */
export function Chats() {
  const [chats, setChats] = useState<ChatRowDTO[] | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [q, setQ] = useState("");
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [openMenu, readMenu] = useReadMenu();
  const [open, setOpen] = useUrlParam("lead");
  const seq = useRef(0);
  const params = useRef({ q: "", unread: false, shown: 0 });
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const load = useCallback(async () => {
    const mine = ++seq.current;
    const p = params.current;
    try {
      const r = await api<{ chats: ChatRowDTO[]; hasMore: boolean }>(`/api/crm/chats?q=${encodeURIComponent(p.q)}${p.unread ? "&unread=1" : ""}`);
      if (mine !== seq.current) return;
      setChats(r.chats);
      setHasMore(r.hasMore);
      params.current.shown = r.chats.length;
      setError(null);
    } catch (e) {
      if (mine === seq.current) setError((e as Error).message);
    }
  }, []);

  const soon = useCallback((ms: number) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void load(), ms);
  }, [load]);

  useEffect(() => {
    void load();
    const poll = setInterval(() => { if (document.visibilityState === "visible") void load(); }, 30_000);
    return () => { clearInterval(poll); if (timer.current) clearTimeout(timer.current); };
  }, [load]);

  useLive((e) => {
    if (e.kind === "settings") return;
    if (e.inbound) ding();
    soon(200);
  });

  const more = async () => {
    const p = params.current;
    try {
      const r = await api<{ chats: ChatRowDTO[]; hasMore: boolean }>(`/api/crm/chats?q=${encodeURIComponent(p.q)}${p.unread ? "&unread=1" : ""}&skip=${chats?.length ?? 0}`);
      setChats((c) => [...(c ?? []), ...r.chats.filter((x) => !(c ?? []).some((y) => y.contactId === x.contactId))]);
      setHasMore(r.hasMore);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <>
      <CrmBar />
      <div className="flex min-h-0 flex-1">
        <aside className="flex w-[340px] shrink-0 flex-col border-r border-gray-200 bg-white">
          <div className="shrink-0 space-y-2 border-b border-gray-100 p-3">
            <label className="relative block">
              <Search size={15} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
              <input
                autoFocus
                value={q}
                onChange={(e) => { setQ(e.target.value); params.current.q = e.target.value; soon(200); }}
                placeholder="Поиск: имя, телефон, текст сообщения"
                className="w-full rounded-lg border border-gray-300 py-1.5 pl-8 pr-3 text-sm outline-none focus:border-gray-900"
              />
            </label>
            <div className="inline-flex rounded-lg bg-gray-100 p-0.5 text-xs font-medium">
              {[[false, "Все"], [true, "Непрочитанные"]].map(([v, label]) => (
                <button key={String(v)} type="button" onClick={() => { setUnreadOnly(v as boolean); params.current.unread = v as boolean; void load(); }} className={`rounded-md px-2.5 py-1 ${unreadOnly === v ? "bg-white shadow-sm" : "text-gray-600"}`}>
                  {label as string}
                </button>
              ))}
            </div>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto">
            {error && <p className="px-3 py-2 text-sm text-red-600">{error}</p>}
            {!chats && !error && <p className="p-6 text-center text-sm text-gray-400">Загрузка…</p>}
            {chats?.length === 0 && <p className="p-6 text-center text-sm text-gray-400">{q || unreadOnly ? "Ничего не найдено" : "Чатов пока нет. Они появятся, когда клиент напишет в WhatsApp."}</p>}
            {chats?.map((c) => <ChatRow key={c.contactId} chat={c} selected={!!c.leadId && c.leadId === open} onOpen={setOpen} onMenu={openMenu} />)}
            {hasMore && <button type="button" onClick={() => void more()} className="w-full py-3 text-xs font-medium text-gray-500 hover:text-gray-900">Показать ещё</button>}
          </div>
        </aside>
        <div className="min-w-0 flex-1">
          {open ? (
            <LeadPanel leadId={open} onOpenLead={setOpen} onGone={() => { setOpen(null); void load(); }} />
          ) : (
            <div className="flex h-full items-center justify-center bg-gray-50 text-sm text-gray-400">Выберите чат слева</div>
          )}
        </div>
      </div>
      {readMenu}
    </>
  );
}

const ChatRow = memo(function ChatRow({ chat, selected, onOpen, onMenu }: { chat: ChatRowDTO; selected: boolean; onOpen: (id: string) => void; onMenu: ReturnType<typeof useReadMenu>[0] }) {
  return (
    <button
      type="button"
      disabled={!chat.leadId}
      onMouseEnter={() => chat.leadId && prefetchLead(chat.leadId)}
      onClick={() => chat.leadId && onOpen(chat.leadId)}
      onContextMenu={(e) => onMenu(e, { contactId: chat.contactId, leadId: chat.leadId, unread: chat.unread, name: chat.name })}
      className={`block w-full border-b border-gray-100 px-3 py-2.5 text-left ${selected ? "bg-gray-100" : "hover:bg-gray-50"}`}
    >
      <div className="flex items-baseline justify-between gap-2">
        <span className={`min-w-0 truncate text-sm ${chat.unread > 0 ? "font-bold" : "font-semibold"} text-gray-900`}>{chat.name}</span>
        <span className={`shrink-0 text-[11px] ${chat.unread > 0 ? "font-semibold text-emerald-600" : "text-gray-400"}`}>{fmtShort(chat.lastMessageAt)}</span>
      </div>
      <p className={`mt-0.5 flex items-center gap-1 text-xs ${chat.unread > 0 ? "font-medium text-gray-900" : "text-gray-500"}`}>
        {!chat.snippet && chat.lastMessageOut && (chat.lastMessageStatus === "FAILED" ? <AlertCircle size={12} className="shrink-0 text-red-600" /> : <CheckCheck size={12} className={`shrink-0 ${chat.lastMessageStatus === "READ" ? "text-sky-500" : "text-gray-400"}`} />)}
        <span className="truncate">{chat.snippet ?? chat.lastMessageText ?? fmtPhone(chat.phone)}</span>
        {chat.unread > 0 && <span className="ml-auto shrink-0 rounded-full bg-emerald-500 px-1.5 text-[10px] font-bold leading-4 text-white">{chat.unread}</span>}
      </p>
      {chat.stageName && (
        <p className="mt-1 flex items-center gap-1.5 text-[11px] text-gray-500">
          <span className="h-2 w-2 shrink-0 rounded-full ring-1 ring-black/10" style={{ backgroundColor: chat.stageColor ?? "#ccc" }} />
          <span className="truncate">{chat.stageName}</span>
        </p>
      )}
    </button>
  );
});
