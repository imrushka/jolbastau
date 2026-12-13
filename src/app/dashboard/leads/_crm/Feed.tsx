"use client";

import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { AlertCircle, Check, CheckCheck, History, Clock, FileText, ListTodo, Paperclip, Send, StickyNote } from "lucide-react";
import type { LeadEventDTO, MessageDTO } from "@/lib/crm/dto";
import { DateTimeInput } from "../../_ui/controls";
import { dayKey, fmtDay, fmtTime } from "./client";

type Item =
  | { kind: "msg"; at: string; key: string; msg: MessageDTO }
  | { kind: "event"; at: string; key: string; event: LeadEventDTO };

/** The conversation: WhatsApp messages with notes and lead history woven in by time, like the amoCRM feed. */
export function Feed({
  chatKey,
  messages,
  events,
  hasMore,
  loadingMore,
  onLoadMore,
  onRetry,
  previews,
  onOpenArchive,
}: {
  /** Changes when another chat is opened: the view jumps to its end. */
  chatKey: string;
  messages: MessageDTO[];
  events: LeadEventDTO[];
  hasMore: boolean;
  loadingMore: boolean;
  onLoadMore: () => void;
  onRetry: (id: string) => void;
  /** Local previews of files still being sent. */
  previews: Map<string, string>;
  /** Opens Wazzup's own copy of the conversation (what was written before this CRM was connected). */
  onOpenArchive?: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const before = useRef<{ height: number; first: string | null }>({ height: 0, first: null });

  const items = useMemo(() => {
    const oldest = messages[0]?.sentAt;
    const list: Item[] = messages.map((m) => ({ kind: "msg", at: m.sentAt, key: `m${m.id}`, msg: m }));
    for (const e of events) {
      // History older than the loaded part of the chat appears once that part is loaded.
      if (hasMore && oldest && e.createdAt < oldest) continue;
      list.push({ kind: "event", at: e.createdAt, key: `e${e.id}`, event: e });
    }
    return list.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
  }, [messages, events, hasMore]);

  const firstKey = items[0]?.key ?? null;
  const lastKey = items[items.length - 1]?.key ?? null;

  useLayoutEffect(() => {
    stick.current = true;
    before.current = { height: 0, first: null };
  }, [chatKey]);

  // Keep the view where the manager left it: glued to the bottom for new messages,
  // and anchored in place when older messages are added above.
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    if (before.current.first && before.current.first !== firstKey && !stick.current) {
      el.scrollTop += el.scrollHeight - before.current.height;
    } else if (stick.current) {
      el.scrollTop = el.scrollHeight;
    }
    before.current = { height: el.scrollHeight, first: firstKey };
  }, [firstKey, lastKey, items.length, chatKey]);

  return (
    <div
      ref={box}
      onScroll={(e) => {
        const el = e.currentTarget;
        stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 140;
      }}
      className="min-h-0 flex-1 overflow-y-auto bg-[#f3f1ec] px-4 py-3 dark:bg-[#0b1014]"
    >
      {hasMore && (
        <div className="mb-3 flex justify-center">
          <button type="button" onClick={onLoadMore} disabled={loadingMore} className="rounded-full bg-white px-3 py-1 text-xs font-medium text-gray-600 shadow-sm hover:text-gray-900 disabled:opacity-50">
            {loadingMore ? "Загрузка…" : "Показать более ранние"}
          </button>
        </div>
      )}
      {!hasMore && onOpenArchive && (
        <div className="mb-3 flex justify-center">
          <button type="button" onClick={onOpenArchive} className="flex items-center gap-1.5 rounded-full bg-white px-3 py-1 text-xs font-medium text-gray-600 shadow-sm hover:text-gray-900">
            <History size={13} /> Более ранняя переписка в Wazzup
          </button>
        </div>
      )}
      {items.length === 0 && <p className="mt-10 text-center text-sm text-gray-400">Сообщений пока нет</p>}
      {items.map((it, i) => {
        const newDay = i === 0 || dayKey(items[i - 1].at) !== dayKey(it.at);
        return (
          <div key={it.key}>
            {newDay && (
              <div className="my-3 flex justify-center">
                <span className="rounded-full bg-white/80 px-3 py-0.5 text-[11px] font-medium text-gray-500 shadow-sm">{fmtDay(it.at)}</span>
              </div>
            )}
            {it.kind === "msg" ? <Bubble msg={it.msg} onRetry={onRetry} preview={previews.get(it.msg.id)} onMediaLoad={() => { if (stick.current && box.current) box.current.scrollTop = box.current.scrollHeight; }} /> : <EventLine event={it.event} />}
          </div>
        );
      })}
    </div>
  );
}

const EventLine = memo(function EventLine({ event }: { event: LeadEventDTO }) {
  if (event.kind === "NOTE") {
    return (
      <div className="my-1.5 flex justify-center">
        <div className="max-w-[80%] rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-gray-800">
          <p className="mb-0.5 flex items-center gap-1 text-[11px] font-medium text-amber-700">
            <StickyNote size={12} /> Примечание{event.authorName ? ` · ${event.authorName}` : ""} · {fmtTime(event.createdAt)}
          </p>
          <p className="whitespace-pre-wrap break-words">{event.text}</p>
        </div>
      </div>
    );
  }
  return (
    <p className="my-1.5 text-center text-[11px] text-gray-500">
      {event.text}
      {event.authorName ? ` · ${event.authorName}` : ""} · {fmtTime(event.createdAt)}
    </p>
  );
});

function StatusIcon({ status }: { status: MessageDTO["status"] }) {
  if (status === "QUEUED") return <Clock size={13} className="text-gray-400" aria-label="Отправляется" />;
  if (status === "SENT") return <Check size={14} className="text-gray-400" aria-label="Отправлено" />;
  if (status === "DELIVERED") return <CheckCheck size={14} className="text-gray-400" aria-label="Доставлено" />;
  if (status === "READ") return <CheckCheck size={14} className="text-sky-500" aria-label="Прочитано" />;
  if (status === "FAILED") return <AlertCircle size={14} className="text-red-600" aria-label="Не отправлено" />;
  return null;
}

const Bubble = memo(function Bubble({ msg, onRetry, preview, onMediaLoad }: { msg: MessageDTO; onRetry: (id: string) => void; preview?: string; onMediaLoad: () => void }) {
  const failed = msg.status === "FAILED";
  const src = preview ?? `/api/crm/media/${msg.id}`;
  return (
    <div className={`my-1 flex ${msg.out ? "justify-end" : "justify-start"}`}>
      <div className={`max-w-[78%] rounded-2xl px-3 py-1.5 text-sm shadow-sm ${msg.out ? (failed ? "rounded-br-md bg-red-50 ring-1 ring-red-200" : "rounded-br-md bg-[#d9fdd3] dark:bg-[#0c4f41]") : "rounded-bl-md bg-white"}`}>
        {msg.isDeleted ? (
          <p className="italic text-gray-400">Сообщение удалено</p>
        ) : (
          <>
            {msg.hasFile && msg.type === "image" && (
              <a href={src} target="_blank" rel="noreferrer">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={src} alt={msg.fileName ?? "Фото"} loading="lazy" onLoad={onMediaLoad} className="mb-1 max-h-72 min-h-12 min-w-12 max-w-full rounded-lg bg-black/5 object-contain" />
              </a>
            )}
            {msg.hasFile && msg.type === "video" && <video src={src} controls preload="metadata" className="mb-1 max-h-72 max-w-full rounded-lg" />}
            {msg.hasFile && msg.type === "audio" && <audio src={src} controls preload="none" className="mb-1 w-64 max-w-full" />}
            {msg.hasFile && !["image", "video", "audio"].includes(msg.type) && (
              <a href={src} target="_blank" rel="noreferrer" className="mb-1 flex items-center gap-2 rounded-lg bg-black/5 px-2.5 py-2 font-medium text-gray-800 hover:bg-black/10">
                <FileText size={18} className="shrink-0 text-gray-500" />
                <span className="truncate">{msg.fileName ?? "Файл"}</span>
              </a>
            )}
            {msg.text && <p className="whitespace-pre-wrap break-words text-gray-900">{msg.text}</p>}
            {!msg.text && !msg.hasFile && <p className="italic text-gray-500">{TYPE_LABEL[msg.type] ?? "Сообщение без текста"}</p>}
          </>
        )}
        <p className="mt-0.5 flex items-center justify-end gap-1 text-[10px] leading-none text-gray-500">
          {msg.out && msg.authorName && <span className="mr-auto pr-2">{msg.authorName}</span>}
          {msg.isEdited && <span>изменено</span>}
          <span>{fmtTime(msg.sentAt)}</span>
          {msg.out && <StatusIcon status={msg.status} />}
        </p>
        {failed && (
          <div className="mt-1 border-t border-red-200 pt-1 text-xs text-red-700">
            <p>{msg.errorText ?? "Не отправлено"}</p>
            <button type="button" onClick={() => onRetry(msg.id)} className="mt-0.5 font-semibold underline">
              Повторить
            </button>
          </div>
        )}
      </div>
    </div>
  );
});

const TYPE_LABEL: Record<string, string> = {
  missing_call: "📞 Пропущенный звонок",
  vcard: "👤 Контакт",
  geo: "📍 Геолокация",
  unsupported: "Сообщение этого типа не поддерживается — посмотрите в WhatsApp",
  wapi_template: "Шаблонное сообщение",
};

export type ComposerMode = "chat" | "note" | "task";

// What the manager was typing survives switching between chats.
const drafts = new Map<string, string>();

export function Composer({
  draftKey,
  disabledReason,
  warning,
  onSend,
  onFile,
  onNote,
  onTask,
}: {
  draftKey: string;
  /** Set when WhatsApp sending is impossible (not connected): the chat tab still shows, with this explanation. */
  disabledReason?: string | null;
  warning?: React.ReactNode;
  onSend: (text: string) => void;
  onFile: (file: File) => Promise<void>;
  onNote: (text: string) => Promise<void>;
  onTask: (text: string, dueAt: Date) => Promise<void>;
}) {
  const [mode, setMode] = useState<ComposerMode>("chat");
  const [text, setText] = useState(() => drafts.get(draftKey) ?? "");
  const [due, setDue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (mode === "chat") drafts.set(draftKey, text);
  }, [text, draftKey, mode]);

  useLayoutEffect(() => {
    const el = area.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
  }, [text, mode]);

  const run = async (fn: () => Promise<void>, keepText = false) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      if (keepText) return;
      setText("");
      setDue("");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const submit = () => {
    const value = text.trim();
    if (mode === "chat") {
      if (!value) return;
      onSend(value); // optimistic: appears in the chat immediately
      setText("");
      drafts.delete(draftKey);
      return;
    }
    if (busy) return;
    if (mode === "note") {
      if (value) void run(() => onNote(value));
      return;
    }
    const at = due ? new Date(due) : null;
    if (!at || Number.isNaN(at.getTime())) return setError("Выберите дату и время");
    void run(() => onTask(value, at));
  };

  const sendFile = (file: File | undefined | null) => {
    if (!file || busy) return;
    void run(() => onFile(file), true);
  };

  const preset = (d: Date) => {
    const p = (n: number) => String(n).padStart(2, "0");
    setDue(`${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`);
  };
  const at = (days: number, h: number) => {
    const d = new Date();
    d.setDate(d.getDate() + days);
    d.setHours(h, 0, 0, 0);
    return d;
  };

  const tab = (m: ComposerMode, label: string, Icon: typeof Send) => (
    <button
      type="button"
      onClick={() => { setMode(m); setError(null); if (m !== "chat") setText(""); else setText(drafts.get(draftKey) ?? ""); }}
      className={`flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium ${mode === m ? "bg-gray-900 text-white" : "text-gray-500 hover:bg-gray-100"}`}
    >
      <Icon size={13} /> {label}
    </button>
  );

  const chatOff = mode === "chat" && !!disabledReason;

  return (
    <div className={`border-t border-gray-200 px-3 pb-3 pt-2 ${mode === "note" ? "bg-amber-50" : mode === "task" ? "bg-sky-50" : "bg-white"}`}>
      <div className="mb-2 flex items-center gap-1">
        {tab("chat", "WhatsApp", Send)}
        {tab("note", "Примечание", StickyNote)}
        {tab("task", "Задача", ListTodo)}
      </div>
      {mode === "chat" && warning && !disabledReason && <div className="mb-2 rounded-lg bg-amber-50 px-3 py-1.5 text-xs text-amber-800">{warning}</div>}
      {chatOff && <p className="mb-2 rounded-lg bg-red-50 px-3 py-1.5 text-xs text-red-700">{disabledReason}</p>}
      {mode === "task" && (
        <div className="mb-2 flex flex-wrap items-center gap-1.5 text-xs">
          <DateTimeInput value={due} onChange={setDue} className="rounded-md border border-gray-300 bg-white px-2 py-1 text-xs outline-none focus:border-gray-900" />
          <button type="button" onClick={() => preset(new Date(Date.now() + 3600_000))} className="rounded-md bg-white px-2 py-1 font-medium text-gray-600 ring-1 ring-gray-200 hover:text-gray-900">Через час</button>
          <button type="button" onClick={() => preset(at(1, 10))} className="rounded-md bg-white px-2 py-1 font-medium text-gray-600 ring-1 ring-gray-200 hover:text-gray-900">Завтра 10:00</button>
          <button type="button" onClick={() => preset(at(3, 10))} className="rounded-md bg-white px-2 py-1 font-medium text-gray-600 ring-1 ring-gray-200 hover:text-gray-900">Через 3 дня</button>
        </div>
      )}
      <div className="flex items-end gap-2">
        {mode === "chat" && (
          <>
            <input ref={fileInput} type="file" hidden onChange={(e) => { sendFile(e.target.files?.[0]); e.target.value = ""; }} />
            <button type="button" title="Прикрепить файл" disabled={busy || chatOff} onClick={() => fileInput.current?.click()} className="mb-0.5 rounded-lg p-2 text-gray-500 hover:bg-gray-100 hover:text-gray-900 disabled:opacity-40">
              <Paperclip size={18} />
            </button>
          </>
        )}
        <textarea
          ref={area}
          autoFocus
          rows={1}
          value={text}
          disabled={chatOff}
          onChange={(e) => setText(e.target.value)}
          onPaste={(e) => {
            const file = [...e.clipboardData.files][0];
            if (mode === "chat" && file) { e.preventDefault(); sendFile(file); }
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              submit();
            }
          }}
          placeholder={mode === "chat" ? "Сообщение в WhatsApp… (Enter — отправить, Shift+Enter — новая строка)" : mode === "note" ? "Примечание — видно только сотрудникам" : "Что нужно сделать (например: перезвонить)"}
          className="max-h-[180px] min-h-[38px] flex-1 resize-none rounded-xl border border-gray-300 bg-white px-3 py-2 text-sm outline-none focus:border-gray-900 disabled:bg-gray-50"
        />
        <button
          type="button"
          onClick={submit}
          disabled={busy || chatOff || (mode !== "task" && !text.trim())}
          className="mb-0.5 inline-flex h-[38px] items-center gap-1.5 rounded-xl bg-gray-900 px-3.5 text-sm font-medium text-white hover:bg-gray-800 disabled:opacity-40"
        >
          {busy ? "…" : mode === "chat" ? <Send size={16} /> : mode === "note" ? "Добавить" : "Поставить"}
        </button>
      </div>
      {error && <p className="mt-1.5 text-xs text-red-600">{error}</p>}
    </div>
  );
}
