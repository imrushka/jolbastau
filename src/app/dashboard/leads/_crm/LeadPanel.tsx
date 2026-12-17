"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Check, ExternalLink, Phone, Trash2, X } from "lucide-react";
import type { LeadFullDTO, LeadTaskDTO, MessageDTO } from "@/lib/crm/dto";
import { api, fmtDateTime, fmtPhone, keepUnread, money, newId, useLive, useMeta, useNow, type Meta } from "./client";
import { cancelTrialAction, setTrialOutcomeAction, undoTrialAction } from "../../_actions/trials";
import { CANCEL_REASONS, canReschedule, NO_SHOW_REASONS, TRIAL_STAGE, type NoShowReason } from "@/lib/lms/trial-rules";
import { TEMPLATE_PRICE_TG } from "@/lib/crm/rules";
import { Select } from "../../_ui/controls";
import { toast } from "../../_ui/toast";
import { TrialPatch } from "../../_ui/trial-bits";
import { TrialDialog, type TrialDialogMode } from "../../_ui/trial-dialog";
import { Composer, Feed } from "./Feed";
import { GroupBox } from "./GroupBox";

// Opening a lead a second time (or after hovering its card) is instant; fresh data replaces it a moment later.
const cache = new Map<string, LeadFullDTO>();
const inflight = new Map<string, Promise<LeadFullDTO>>();

function fetchLead(id: string): Promise<LeadFullDTO> {
  let p = inflight.get(id);
  if (!p) {
    p = api<LeadFullDTO>(`/api/crm/leads/${id}`).then((d) => { cache.set(id, d); return d; }).finally(() => inflight.delete(id));
    inflight.set(id, p);
  }
  return p;
}

/** Warm the cache, e.g. when the pointer rests on a card. */
export function prefetchLead(id: string) {
  if (!cache.has(id)) void fetchLead(id).catch(() => {});
}

interface Unsent { text?: string; contentUri?: string; fileName?: string; type?: string }

export function LeadPanel({ leadId, onClose, onOpenLead, onGone }: { leadId: string; onClose?: () => void; onOpenLead: (id: string) => void; onGone?: () => void }) {
  const meta = useMeta();
  const now = useNow();
  const [data, setData] = useState<LeadFullDTO | null>(() => cache.get(leadId) ?? null);
  const [older, setOlder] = useState<MessageDTO[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [archive, setArchive] = useState(false);
  const [pending, setPending] = useState<MessageDTO[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [previews] = useState(() => new Map<string, string>());
  const unsent = useRef(new Map<string, Unsent>());
  const current = useRef(leadId);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const contactId = data?.contact.id ?? null;

  const seq = useRef(0);
  const refetch = useCallback(async (first = false) => {
    const id = current.current;
    const mine = ++seq.current;
    try {
      // The first load may reuse a request started by hovering the card; later ones must be fresh.
      const d = first ? await fetchLead(id) : await api<LeadFullDTO>(`/api/crm/leads/${id}`);
      if (current.current !== id || mine !== seq.current) return;
      cache.set(id, d);
      setData(d);
      setPending((p) => p.filter((m) => !d.messages.some((s) => s.id === m.id)));
      setError(null);
    } catch (e) {
      if (current.current !== id || mine !== seq.current) return;
      if ((e as Error).message === "Сделка не найдена") onGone?.();
      setError((e as Error).message);
    }
  }, [onGone]);

  // Another lead was opened in the same panel.
  useEffect(() => {
    current.current = leadId;
    const cached = cache.get(leadId) ?? null;
    setData(cached);
    setOlder([]);
    setPending([]);
    setHasMore(cached?.hasMoreMessages ?? false);
    setError(null);
    void refetch(true);
  }, [leadId, refetch]);

  useEffect(() => {
    if (data && older.length === 0) setHasMore(data.hasMoreMessages);
  }, [data, older.length]);

  // Seeing the chat clears its unread counter — unless the main administrator is only looking in on
  // somebody else's deal: then the server keeps it, and the panel says so.
  const unread = data?.contact.unread ?? 0;
  const [watching, setWatching] = useState<string | null>(null);
  // Opening a deal reads it, also one marked unread by hand earlier; a mark made while it is open stays.
  useEffect(() => { keepUnread.delete(leadId); }, [leadId]);
  useEffect(() => {
    if (!contactId || unread === 0 || document.visibilityState !== "visible" || keepUnread.has(leadId)) return;
    void api<{ ok: true; kept?: boolean }>(`/api/crm/chats/${contactId}/read?lead=${encodeURIComponent(leadId)}`, { method: "POST" })
      .then((r) => setWatching(r.kept ? contactId : null))
      .catch(() => {});
  }, [contactId, unread, leadId]);
  const markRead = () => {
    if (!contactId) return;
    void api(`/api/crm/chats/${contactId}/read?force=1`, { method: "POST" }).then(() => refetch()).catch((e) => setError((e as Error).message));
  };

  useLive((e) => {
    if (e.kind === "resync" || e.leadId === leadId || (e.contactId && e.contactId === contactId)) {
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => void refetch(), 80);
    }
  });
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  const act = useCallback(async (fn: () => Promise<unknown>) => {
    try {
      await fn();
      setError(null);
      await refetch();
    } catch (e) {
      // Refresh first: a successful refresh clears older errors, and this one must stay visible.
      await refetch();
      setError((e as Error).message);
    }
  }, [refetch]);

  const patch = useCallback((body: Record<string, unknown>) => act(() => api(`/api/crm/leads/${leadId}`, { method: "PATCH", body })), [act, leadId]);

  const post = useCallback(async (id: string, contact: string, payload: Unsent) => {
    try {
      await api(`/api/crm/chats/${contact}/messages`, { body: { id, ...payload } });
      unsent.current.delete(id);
    } catch (e) {
      // The server may not have the message at all: keep it on screen, marked, with a retry.
      unsent.current.set(id, payload);
      setPending((p) => p.map((m) => (m.id === id ? { ...m, status: "FAILED", errorText: `${(e as Error).message}. Сообщение не отправлено.` } : m)));
    }
    void refetch();
  }, [refetch]);

  const send = useCallback((payload: Unsent, preview?: string) => {
    if (!contactId || !meta) return;
    const id = newId();
    if (preview) previews.set(id, preview);
    setPending((p) => [...p, {
      id, out: true, type: payload.type ?? "text", text: payload.text ?? null, fileName: payload.fileName ?? null, hasFile: !!payload.contentUri,
      status: "QUEUED", errorText: null, authorName: meta.me.name, sentAt: new Date().toISOString(), isEdited: false, isDeleted: false,
    }]);
    void post(id, contactId, payload);
  }, [contactId, meta, post, previews]);

  const retry = useCallback((id: string) => {
    const payload = unsent.current.get(id);
    if (payload && contactId) {
      setPending((p) => p.map((m) => (m.id === id ? { ...m, status: "QUEUED", errorText: null } : m)));
      void post(id, contactId, payload);
    } else {
      void act(() => api(`/api/crm/messages/${id}/retry`, { method: "POST" }));
    }
  }, [act, contactId, post]);

  const loadMore = useCallback(async () => {
    if (!contactId || !data) return;
    const first = older[0] ?? data.messages[0];
    if (!first) return;
    setLoadingMore(true);
    try {
      const page = await api<{ messages: MessageDTO[]; hasMore: boolean }>(`/api/crm/chats/${contactId}/messages?before=${encodeURIComponent(first.sentAt)}`);
      setOlder((o) => [...page.messages, ...o]);
      setHasMore(page.hasMore);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoadingMore(false);
    }
  }, [contactId, data, older]);

  if (!data || !meta) {
    return (
      <div className="flex h-full items-center justify-center bg-white text-sm text-gray-400">
        {error ? <span className="text-red-600">{error}</span> : "Загрузка…"}
      </div>
    );
  }

  const seen = new Set<string>();
  const messages = [...older, ...data.messages, ...pending].filter((m) => (seen.has(m.id) ? false : (seen.add(m.id), true)));
  const windowOpen = !!data.contact.lastInboundAt && now - new Date(data.contact.lastInboundAt).getTime() < 24 * 3600_000;

  return (
    <div className="flex h-full min-h-0 bg-white">
      <Info key={data.lead.id} data={data} meta={meta} patch={patch} act={act} onOpenLead={onOpenLead} onClose={onClose} onGone={onGone} error={error} />
      <div className="flex min-w-0 flex-1 flex-col border-l border-gray-200">
        {watching === data.contact.id && data.contact.unread > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-sky-200 bg-sky-50 px-4 py-2 text-xs text-sky-900">
            <span>
              Вы смотрите чат как администратор: {data.contact.unread === 1 ? "новое сообщение остаётся непрочитанным" : `новые сообщения (${data.contact.unread}) остаются непрочитанными`}
              {" "}для {meta.users.find((u) => u.id === data.lead.responsibleId)?.name ?? "менеджера"}. Ответ в чат отметит их прочитанными.
            </span>
            <button type="button" onClick={markRead} className="shrink-0 font-medium underline hover:text-sky-950">Отметить прочитанными</button>
          </div>
        )}
        <Feed chatKey={leadId} messages={messages} events={data.events} hasMore={hasMore} loadingMore={loadingMore} onLoadMore={loadMore} onRetry={retry} previews={previews} onOpenArchive={data.connected ? () => setArchive(true) : undefined} />
        <Composer
          key={data.contact.id}
          draftKey={data.contact.id}
          disabledReason={data.connected ? null : "Wazzup ещё не подключён — сообщения в WhatsApp не отправляются. Подключите его в настройках раздела «Лиды»."}
          warning={windowOpen ? null : meta.template ? (
            <>
              <p>{data.contact.lastInboundAt ? "Клиент не писал больше 24 часов" : "Клиент ещё не писал вам"}. Сообщение уйдёт платным шаблоном WhatsApp и дойдёт: только текст, одним абзацем, до 1000 символов. Файлы — после ответа клиента.</p>
              <p className="mt-1 font-semibold">Каждое такое сообщение стоит компании {TEMPLATE_PRICE_TG} ₸. После ответа клиента переписка снова бесплатная.</p>
            </>
          ) : data.contact.lastInboundAt ? "Клиент не писал больше 24 часов. WhatsApp Business доставит обычное сообщение, только если клиент напишет первым." : "Клиент ещё не писал вам. WhatsApp Business не доставляет обычные сообщения первым — нужен шаблон или сообщение от клиента."}
          onSend={(text) => send({ text })}
          onFile={async (file) => {
            const form = new FormData();
            form.set("file", file);
            const up = await api<{ url: string; fileName: string; type: string }>("/api/crm/upload", { form });
            send({ contentUri: up.url, fileName: up.fileName, type: up.type }, up.type === "image" ? URL.createObjectURL(file) : undefined);
          }}
          onNote={(text) => api(`/api/crm/leads/${leadId}/notes`, { body: { text } }).then(() => refetch())}
          onTask={(text, dueAt) => api(`/api/crm/leads/${leadId}/tasks`, { body: { text, dueAt: dueAt.toISOString() } }).then(() => refetch())}
        />
      </div>
      {archive && <WazzupWindow contactId={data.contact.id} name={data.contact.name} onClose={() => setArchive(false)} />}
    </div>
  );
}

/** Wazzup's own chat window for this client: shows the conversation from before this CRM was connected. */
function WazzupWindow({ contactId, name, onClose }: { contactId: string; name: string; onClose: () => void }) {
  const [state, setState] = useState<{ url?: string; error?: string }>({});
  useEffect(() => {
    let alive = true;
    api<{ url: string }>(`/api/crm/chats/${contactId}/wazzup`, { method: "POST" })
      .then((r) => { if (alive) setState({ url: r.url }); })
      .catch((e: Error) => { if (alive) setState({ error: e.message }); });
    return () => { alive = false; };
  }, [contactId]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && !document.querySelector("[data-popover-open]")) { e.stopPropagation(); onClose(); } };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4" role="dialog" aria-modal="true">
      <button type="button" aria-label="Закрыть" className="absolute inset-0 cursor-default bg-black/45" onClick={onClose} />
      <div className="relative flex h-[88vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-gray-200 px-4 py-2.5">
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold">Переписка в Wazzup · {name}</p>
            <p className="text-xs text-gray-500">Здесь видно всё, что было до переезда. Отвечайте клиенту в основном окне сделки.</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Закрыть" className="rounded-lg p-1.5 text-gray-500 hover:bg-gray-100 hover:text-gray-900"><X size={18} /></button>
        </div>
        {state.url ? (
          <iframe src={state.url} title="Переписка в Wazzup" allow="microphone *; clipboard-write *" className="min-h-0 w-full flex-1 border-0" />
        ) : (
          <p className={`m-auto px-6 text-center text-sm ${state.error ? "text-red-600" : "text-gray-400"}`}>{state.error ?? "Открываем переписку…"}</p>
        )}
      </div>
    </div>
  );
}

/** Text that turns into an input when clicked; saves on Enter or when focus leaves. */
function Editable({ value, shown, onSave, className = "", numeric = false, placeholder }: { value: string; shown?: string; onSave: (v: string) => void; className?: string; numeric?: boolean; placeholder?: string }) {
  const [draft, setDraft] = useState<string | null>(null);
  if (draft === null) {
    return (
      <button type="button" onClick={() => setDraft(value)} className={`w-full truncate rounded-md px-1.5 py-0.5 text-left hover:bg-gray-100 ${className}`} title="Нажмите, чтобы изменить">
        {value ? (shown ?? value) : <span className="text-gray-400">{placeholder ?? "—"}</span>}
      </button>
    );
  }
  const commit = () => {
    const v = draft.trim();
    setDraft(null);
    if (v !== value) onSave(v);
  };
  return (
    <input
      autoFocus
      value={draft}
      inputMode={numeric ? "numeric" : undefined}
      onChange={(e) => setDraft(numeric ? e.target.value.replace(/[^\d]/g, "") : e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => { if (e.key === "Enter") commit(); if (e.key === "Escape") setDraft(null); }}
      className={`w-full rounded-md border border-gray-900 px-1.5 py-0.5 outline-none ${className}`}
    />
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[104px_minmax(0,1fr)] items-center gap-2 py-1">
      <span className="text-xs text-gray-500">{label}</span>
      <div className="min-w-0 text-sm">{children}</div>
    </div>
  );
}

const ORDER_LABEL = { CANCELLED: "Отменён", UNPAID: "Не оплачен", PREPAID: "Предоплата", PAID: "Оплачен полностью" } as const;
const ORDER_TONE = { CANCELLED: "bg-gray-100 text-gray-600", UNPAID: "bg-red-50 text-red-700", PREPAID: "bg-amber-50 text-amber-800", PAID: "bg-emerald-50 text-emerald-700" } as const;
const CERT_TEXT = { NONE: null, WAIT_PAYMENT: "ждёт полной оплаты", TO_LAUNCH: "нужно запустить", IN_PROGRESS: "готовится", READY: "пора скачать", RECEIVED: "получен" } as const;

/** What the client is buying on this deal and how much of it is paid. Payments are taken on the order page. */
function OrderBox({ order }: { order: NonNullable<LeadFullDTO["order"]> }) {
  const cert = CERT_TEXT[order.cert.status];
  const urgent = order.cert.status === "TO_LAUNCH" || order.cert.status === "READY";
  return (
    <div className="border-b border-gray-100 px-4 py-2.5">
      <div className="mb-1 flex items-center justify-between gap-2">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-400">Заказ</p>
        <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${ORDER_TONE[order.status]}`}>{ORDER_LABEL[order.status]}</span>
      </div>
      <p className="text-sm font-medium text-gray-900">{order.packageName ?? "Свой набор"}</p>
      <p className="text-xs text-gray-500">{order.contents}</p>
      <p className="mt-1 text-sm">
        {money(order.amount)}{order.discountPct > 0 && <span className="text-gray-500"> (скидка {order.discountPct}%)</span>}
        {order.status === "PREPAID" && <> · внесено {money(order.paid)} · <span className="font-semibold text-red-700">долг {money(order.due)}</span></>}
      </p>
      {order.dueText && <p className={`mt-0.5 text-xs ${order.dueUrgent ? "font-semibold text-red-700" : "text-gray-500"}`}>{order.dueText[0].toUpperCase() + order.dueText.slice(1)}</p>}
      {cert && <p className={`mt-0.5 text-xs ${urgent ? "font-semibold text-red-700" : "text-gray-500"}`}>Сертификат: {cert}{order.cert.status === "IN_PROGRESS" && `, ещё ${order.cert.daysLeft} дн.`}</p>}
      <a href={`/dashboard/sales/${order.id}`} className="mt-1.5 inline-flex rounded-lg bg-gray-900 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-gray-800">
        {order.status === "UNPAID" || order.status === "PREPAID" ? "Принять оплату / открыть заказ" : "Открыть заказ"}
      </a>
    </div>
  );
}

function Info({ data, meta, patch, act, onOpenLead, onClose, onGone, error }: {
  data: LeadFullDTO; meta: Meta; patch: (b: Record<string, unknown>) => Promise<void>; act: (fn: () => Promise<unknown>) => Promise<void>;
  onOpenLead: (id: string) => void; onClose?: () => void; onGone?: () => void; error: string | null;
}) {
  const { lead, contact } = data;
  const stage = meta.stages.find((s) => s.id === lead.stageId);
  const [askReason, setAskReason] = useState<string | null>(null);
  const [tag, setTag] = useState("");
  const [armed, setArmed] = useState(false);
  const [copied, setCopied] = useState(false);
  const reason = meta.reasons.find((r) => r.id === lead.lossReasonId);
  const [dialog, setDialog] = useState<TrialDialogMode | null>(null);
  const [cancelling, setCancelling] = useState(false);
  /** «Не пришёл» was pressed: the card asks whether the client had warned. */
  const [absent, setAbsent] = useState(false);
  const [cancelNote, setCancelNote] = useState("");
  const trial = data.trial;
  const live = trial?.state === "UPCOMING" || trial?.state === "NOW";
  const closed = stage?.kind === "WON" || stage?.kind === "LOST";
  // A second, unrelated purchase of the same client: its own deal next to this one.
  const addDeal = () => act(async () => {
    const r = await api<{ id: string; created: boolean }>(`/api/crm/leads/${lead.id}/renew`, { method: "POST" });
    onOpenLead(r.id);
    toast(r.created ? "Создана отдельная сделка — оформите в ней продажу" : "У клиента уже есть сделка без заказа — открыл её", {
      undo: r.created ? async () => {
        try {
          await api(`/api/crm/leads/${r.id}/renew`, { method: "DELETE" });
          onOpenLead(lead.id);
          return { text: "Сделка убрана" };
        } catch (e) {
          return { error: (e as Error).message };
        }
      } : undefined,
    });
  });
  const book = () => setDialog({ kind: "lead", leadId: lead.id, name: data.person.name });
  const reschedule = () => trial && setDialog({ kind: "reschedule", fromId: trial.id, name: trial.studentName ?? data.person.name, was: `${fmtDateTime(trial.startsAt)}${trial.teacherName ? ` · ${trial.teacherName}` : ""}`, branchId: trial.branchId });

  const pickStage = (stageId: string) => {
    const target = meta.stages.find((s) => s.id === stageId);
    if (target?.kind === "LOST") setAskReason(stageId);
    // «Записан на пробный» is reached by booking: the window opens, closing it leaves the deal where it is.
    else if (stageId === TRIAL_STAGE && !live) (trial && canReschedule(trial.state) ? reschedule : book)();
    else void patch({ stageId });
  };

  const cancelTrial = (code: string) =>
    act(async () => {
      if (!trial) return;
      const r = await cancelTrialAction({ lessonId: trial.id, reason: code, note: cancelNote });
      if (r.error) throw new Error(r.error);
      setCancelling(false);
      setCancelNote("");
      const undo = r.undo;
      toast(r.text ?? "Пробный отменён", { undo: undo ? () => undoTrialAction(undo) : undefined });
    });

  // A trial has no attendance card and the clock does not close it: the manager says how it ended.
  const trialOutcome = (outcome: "HELD" | "NO_SHOW", reason: NoShowReason | null = null) =>
    act(async () => {
      if (!trial) return;
      const id = trial.id;
      const r = await setTrialOutcomeAction({ lessonId: id, outcome, reason });
      if (r.error) throw new Error(r.error);
      setAbsent(false);
      const prev = r.prev;
      toast(r.text ?? "Готово", { undo: prev ? () => setTrialOutcomeAction({ lessonId: id, outcome: prev.outcome, reason: prev.reason }) : undefined });
    });

  const openTasks = data.tasks.filter((t) => !t.doneAt);
  const doneTasks = data.tasks.filter((t) => t.doneAt);
  const lms = (path: string) => `/dashboard/leads/${lead.id}/student?next=${encodeURIComponent(path)}`;

  return (
    <aside className="flex w-[330px] shrink-0 flex-col overflow-y-auto">
      <div className="border-b border-gray-100 px-4 pb-3 pt-3">
        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <Editable value={lead.name} onSave={(name) => void patch({ name })} className="text-base font-semibold text-gray-900" />
            <p className="px-1.5 text-xs text-gray-400">Сделка #{lead.number} · создана {fmtDateTime(lead.createdAt)}</p>
          </div>
          {onClose && (
            <button type="button" onClick={onClose} title="Закрыть (Esc)" className="rounded-lg p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-900">
              <X size={18} />
            </button>
          )}
        </div>
        <div className="mt-2.5">
          <Select
            value={lead.stageId}
            onChange={pickStage}
            aria-label="Этап сделки"
            search={false}
            className="w-full rounded-lg border-0 px-3 py-2 text-sm font-semibold text-black outline-none ring-1 ring-black/10"
            style={{ backgroundColor: stage?.color ?? "#eee" }}
            options={meta.stages.map((s) => ({ value: s.id, label: s.name }))}
          />
          {data.canRenew && (
            <div className={`mt-2 rounded-xl p-2.5 ${contact.attention ? "bg-amber-50 ring-1 ring-amber-200" : "bg-gray-50 ring-1 ring-gray-200"}`}>
              <p className="text-xs text-gray-700">{contact.attention ? "Клиент написал после закрытия сделки." : "Сделка закрыта."} Если это новая продажа — начните новую сделку, эта останется в истории.</p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => void act(async () => { const r = await api<{ id: string }>(`/api/crm/leads/${lead.id}/renew`, { method: "POST" }); onOpenLead(r.id); })}
                  className="rounded-lg bg-gray-900 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-gray-800"
                >
                  + Новая сделка
                </button>
                {contact.attention && (
                  <button type="button" onClick={() => void act(() => api(`/api/crm/chats/${contact.id}/dismiss`, { method: "POST" }))} className="rounded-lg bg-white px-2.5 py-1.5 text-xs font-medium text-gray-700 ring-1 ring-gray-300 hover:ring-gray-900">
                    Не требует ответа
                  </button>
                )}
              </div>
            </div>
          )}
          {stage?.kind === "LOST" && !askReason && (
            <button type="button" onClick={() => setAskReason(lead.stageId)} className="mt-1 text-xs text-gray-600 underline">
              Причина: {reason?.name ?? "не указана"}
            </button>
          )}
          {askReason && (
            <div className="mt-2 rounded-xl border border-gray-200 bg-gray-50 p-2">
              <p className="mb-1.5 px-1 text-xs font-medium text-gray-700">Почему сделка не состоялась?</p>
              <div className="flex flex-col gap-1">
                {meta.reasons.map((r) => (
                  <button key={r.id} type="button" onClick={() => { const stageId = askReason; setAskReason(null); void patch({ stageId, lossReasonId: r.id }); }} className="rounded-lg bg-white px-2.5 py-1.5 text-left text-sm ring-1 ring-gray-200 hover:ring-gray-900">
                    {r.name}
                  </button>
                ))}
                {meta.reasons.length === 0 && <p className="px-1 text-xs text-gray-500">Добавьте причины отказа в настройках.</p>}
                <button type="button" onClick={() => setAskReason(null)} className="px-1 pt-1 text-left text-xs text-gray-500 hover:text-gray-900">Отмена</button>
              </div>
            </div>
          )}
        </div>
        {error && <p className="mt-2 rounded-lg bg-red-50 px-2.5 py-1.5 text-xs text-red-700">{error}</p>}
      </div>

      <div className="border-b border-gray-100 px-4 py-2.5">
        <Row label="Бюджет">
          <Editable numeric value={lead.budget ? String(lead.budget) : ""} shown={money(lead.budget)} placeholder="0 ₸" onSave={(v) => void patch({ budget: Number(v) || 0 })} className="font-medium" />
        </Row>
        <Row label="Ответственный">
          <Select
            value={lead.responsibleId ?? ""}
            onChange={(v) => void patch({ responsibleId: v || null })}
            aria-label="Ответственный"
            className="w-full rounded-md bg-transparent px-1 py-0.5 outline-none hover:bg-gray-100"
            options={[{ value: "", label: "Не назначен" }, ...meta.users.map((u) => ({ value: u.id, label: u.name }))]}
          />
        </Row>
        <Row label="Теги">
          <div className="flex flex-wrap items-center gap-1 px-1">
            {lead.tags.map((t) => (
              <span key={t} className="inline-flex items-center gap-1 rounded-full bg-gray-100 px-2 py-0.5 text-xs">
                {t}
                <button type="button" onClick={() => void patch({ tags: lead.tags.filter((x) => x !== t) })} className="text-gray-400 hover:text-gray-900" aria-label={`Убрать тег ${t}`}>×</button>
              </span>
            ))}
            <input
              value={tag}
              onChange={(e) => setTag(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter" && tag.trim()) { void patch({ tags: [...lead.tags, tag.trim()] }); setTag(""); } }}
              placeholder="+ тег"
              className="w-16 min-w-0 flex-1 bg-transparent py-0.5 text-xs outline-none placeholder:text-gray-400"
            />
          </div>
        </Row>
      </div>

      <div className="border-b border-gray-100 px-4 py-2.5">
        <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-gray-400">Клиент</p>
        <Row label="Имя"><Editable value={contact.name} onSave={(contactName) => void patch({ contactName })} className="font-medium" /></Row>
        {data.person.other && <Row label="Сделка для"><span className="px-1.5 font-medium">{data.person.name}</span></Row>}
        <Row label="WhatsApp">
          <button
            type="button"
            onClick={() => { void navigator.clipboard?.writeText(`+${contact.phone ?? ""}`); setCopied(true); setTimeout(() => setCopied(false), 1200); }}
            className="flex items-center gap-1.5 rounded-md px-1.5 py-0.5 hover:bg-gray-100"
            title="Скопировать номер"
          >
            <Phone size={13} className="text-gray-400" /> {fmtPhone(contact.phone)} {copied && <span className="text-xs text-emerald-600">скопировано</span>}
          </button>
        </Row>
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          {(!data.order || data.order.status === "CANCELLED") && (
            <a href={lms(`/dashboard/sales/new?lead=${lead.id}`)} className="rounded-lg border border-gray-300 px-2.5 py-1 text-xs font-medium text-gray-700 hover:bg-gray-50">Оформить продажу</a>
          )}
          {data.canAddDeal && (
            <button
              type="button" onClick={() => void addDeal()} title="Клиент покупает что-то ещё, не связанное с этим заказом: у покупки будет своя сделка и свой заказ"
              className="rounded-lg border border-gray-300 px-2.5 py-1 text-xs font-medium text-gray-700 hover:bg-gray-50"
            >
              + Отдельная покупка
            </button>
          )}
          {data.person.studentId && (
            <Link href={`/dashboard/students/${data.person.studentId}`} className="inline-flex items-center gap-1 rounded-lg px-1.5 py-1 text-xs font-medium text-gray-500 hover:text-gray-900">
              Карточка студента <ExternalLink size={11} />
            </Link>
          )}
          {data.person.studentId && (
            <Link href={`/dashboard/students/${data.person.studentId}/history`} className="inline-flex items-center gap-1 rounded-lg px-1.5 py-1 text-xs font-medium text-gray-500 hover:text-gray-900">
              История клиента <ExternalLink size={11} />
            </Link>
          )}
        </div>
      </div>

      <div className="border-b border-gray-100 px-4 py-2.5">
        <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-gray-400">Пробный урок</p>
        {trial ? (
          <div className={`rounded-xl px-3 py-2.5 ring-1 ${trial.state === "NO_SHOW" || trial.state === "CANCELLED" ? "bg-red-50/60 ring-red-200" : trial.state === "PENDING" ? "bg-amber-50 ring-amber-300" : "bg-gray-50 ring-gray-200"}`}>
            <TrialPatch state={trial.state} reschedules={trial.reschedules} />
            <a href={`/dashboard/lessons/${trial.id}`} className="mt-1 block text-sm font-semibold text-gray-900 hover:underline">{fmtDateTime(trial.startsAt)}</a>
            <p className="text-xs text-gray-600">{[trial.teacherName, trial.branchName, trial.roomName].filter(Boolean).join(" · ")}</p>
            {data.person.other && <p className="text-xs text-gray-600">Придёт: {trial.studentName}</p>}
            {trial.state === "CANCELLED" && trial.cancelReason && <p className="text-xs text-gray-600">Причина: {trial.cancelReason}</p>}
            {trial.state === "PENDING" && <p className="mt-1 text-xs font-medium text-amber-900">Время пробного прошло. Отметьте, чем он закончился.</p>}
            {trial.state === "NO_SHOW" && trial.noShowReason && (
              <p className={`mt-1 text-xs ${trial.noShowReason === "WARNED" ? "font-medium text-amber-800" : "text-gray-600"}`}>
                {trial.noShowReason === "WARNED" ? "Клиент предупреждал заранее — запись нужно было отменить" : "Не предупредил"}
              </p>
            )}
            {!closed && trial.state === "NO_SHOW" && !trial.noShowReason && !absent && (
              <div className="mt-1.5 flex flex-wrap items-center gap-1">
                <span className="text-xs text-gray-600">Предупреждал?</span>
                <button type="button" onClick={() => void trialOutcome("NO_SHOW", "SILENT")} className="rounded-lg bg-white px-2 py-1 text-xs font-medium text-gray-700 ring-1 ring-gray-300 hover:ring-gray-900">Нет</button>
                <button type="button" onClick={() => void trialOutcome("NO_SHOW", "WARNED")} className="rounded-lg bg-white px-2 py-1 text-xs font-medium text-gray-700 ring-1 ring-gray-300 hover:ring-gray-900">Да, заранее</button>
              </div>
            )}
            {!closed && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {canReschedule(trial.state) && (
                  <button type="button" onClick={reschedule} className={`rounded-lg px-2.5 py-1.5 text-xs font-medium ${live ? "bg-white text-gray-700 ring-1 ring-gray-300 hover:ring-gray-900" : "bg-gray-900 text-white hover:bg-gray-800"}`}>Перенести</button>
                )}
                {(trial.state === "PENDING" || trial.state === "NOW") && !absent && (
                  <button type="button" onClick={() => void trialOutcome("HELD")} className="rounded-lg bg-emerald-600 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-emerald-700">Был на пробном</button>
                )}
                {(trial.state === "PENDING" || trial.state === "NOW" || trial.state === "DONE") && !absent && (
                  <button type="button" onClick={() => setAbsent(true)} className="rounded-lg bg-white px-2.5 py-1.5 text-xs font-medium text-red-700 ring-1 ring-red-200 hover:ring-red-600">Не пришёл</button>
                )}
                {trial.state === "NO_SHOW" && (
                  <button type="button" onClick={() => void trialOutcome("HELD")} className="rounded-lg bg-white px-2.5 py-1.5 text-xs font-medium text-gray-700 ring-1 ring-gray-300 hover:ring-gray-900">Всё-таки был</button>
                )}
                {trial.state === "UPCOMING" && !cancelling && (
                  <button type="button" onClick={() => setCancelling(true)} className="rounded-lg bg-white px-2.5 py-1.5 text-xs font-medium text-red-700 ring-1 ring-red-200 hover:ring-red-600">Отменить</button>
                )}
              </div>
            )}
            {!closed && live && !cancelling && (
              <button type="button" onClick={() => setDialog({ kind: "lead", leadId: lead.id, name: data.person.name, friend: true })} className="mt-2 block text-left text-xs text-gray-500 underline hover:text-gray-900">+ Записать ещё одного человека (друга, родственника)</button>
            )}
            {absent && !closed && (
              <div className="mt-2 flex flex-col gap-1">
                <p className="text-xs font-medium text-gray-700">Клиент предупреждал, что не придёт?</p>
                {NO_SHOW_REASONS.map(([code, label]) => (
                  <button key={code} type="button" onClick={() => void trialOutcome("NO_SHOW", code)} className="rounded-lg bg-white px-2.5 py-1.5 text-left text-sm ring-1 ring-gray-200 hover:ring-gray-900">{label}</button>
                ))}
                <button type="button" onClick={() => setAbsent(false)} className="pt-0.5 text-left text-xs text-gray-500 hover:text-gray-900">Назад</button>
              </div>
            )}
            {(trial.state === "PENDING" || trial.state === "NOW") && !closed && !absent && (
              <p className="mt-1.5 text-xs text-gray-500">Купил сразу? Нажмите «Оформить продажу» — пробный отметится сам.</p>
            )}
            {cancelling && (
              <div className="mt-2 flex flex-col gap-1">
                <p className="text-xs font-medium text-gray-700">Почему отменяем?</p>
                {CANCEL_REASONS.filter(([c]) => c !== "OTHER").map(([code, label]) => (
                  <button key={code} type="button" onClick={() => void cancelTrial(code)} className="rounded-lg bg-white px-2.5 py-1.5 text-left text-sm ring-1 ring-gray-200 hover:ring-gray-900">{label}</button>
                ))}
                <div className="flex gap-1">
                  <input value={cancelNote} onChange={(e) => setCancelNote(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && cancelNote.trim()) void cancelTrial("OTHER"); }} placeholder="Другая причина…" className="min-w-0 flex-1 rounded-lg border border-gray-300 bg-white px-2.5 py-1.5 text-sm outline-none focus:border-gray-900" />
                  <button type="button" disabled={!cancelNote.trim()} onClick={() => void cancelTrial("OTHER")} className="rounded-lg bg-gray-900 px-2.5 text-xs font-medium text-white disabled:opacity-40">OK</button>
                </div>
                <button type="button" onClick={() => setCancelling(false)} className="pt-0.5 text-left text-xs text-gray-500 hover:text-gray-900">Не отменять</button>
              </div>
            )}
          </div>
        ) : (
          <>
            {lead.stageId === TRIAL_STAGE && <p className="mb-1.5 rounded-lg bg-amber-50 px-2.5 py-1.5 text-xs text-amber-900 ring-1 ring-amber-200">Сделка на этапе «{stage?.name}», но пробного в расписании нет.</p>}
            {closed ? <p className="text-xs text-gray-400">Не было</p> : (
              <button type="button" onClick={book} className="rounded-lg bg-gray-900 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-gray-800">Записать на пробный</button>
            )}
          </>
        )}
        {trial && !closed && !live && trial.state === "DONE" && <p className="mt-1 text-xs text-gray-400">Клиент был на пробном.</p>}
      </div>
      {dialog && <TrialDialog mode={dialog} onClose={() => setDialog(null)} onDone={() => void act(async () => {})} />}

      {data.order && <OrderBox order={data.order} />}
      <GroupBox leadId={lead.id} rev={`${data.events.length}:${data.order?.id ?? ""}:${data.order?.paid ?? 0}:${data.order?.status ?? ""}`} closedLost={stage?.kind === "LOST"} saleHref={data.order && data.order.status !== "CANCELLED" ? `/dashboard/sales/${data.order.id}` : `/dashboard/sales/new?lead=${lead.id}`} />

      <div className="border-b border-gray-100 px-4 py-2.5">
        <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-gray-400">Задачи</p>
        {openTasks.length === 0 && <p className={`text-xs ${lead.closedAt ? "text-gray-400" : "font-medium text-red-600"}`}>{lead.closedAt ? "Нет задач" : "Нет задач — поставьте следующую в поле ввода справа"}</p>}
        <div className="flex flex-col gap-1.5">
          {openTasks.map((t) => <TaskRow key={t.id} task={t} act={act} />)}
        </div>
        {doneTasks.length > 0 && (
          <details className="mt-2">
            <summary className="cursor-pointer text-xs text-gray-400 hover:text-gray-700">Выполненные: {doneTasks.length}</summary>
            <ul className="mt-1 flex flex-col gap-1">
              {doneTasks.map((t) => (
                <li key={t.id} className="text-xs text-gray-500">
                  <span className="line-through">{t.text}</span>{t.result ? ` — ${t.result}` : ""}
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>

      {data.otherLeads.length > 0 && (
        <div className="border-b border-gray-100 px-4 py-2.5">
          <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-gray-400">Другие сделки клиента</p>
          {data.otherLeads.map((o) => (
            <button key={o.id} type="button" onClick={() => onOpenLead(o.id)} className="block w-full truncate rounded-md px-1.5 py-1 text-left text-sm hover:bg-gray-100">
              #{o.number} {o.name} <span className="text-xs text-gray-400">· {o.stageName}</span>
            </button>
          ))}
        </div>
      )}

      {meta.admin && (
      <div className="mt-auto px-4 py-3">
        <button
          type="button"
          onClick={() => {
            if (!armed) { setArmed(true); setTimeout(() => setArmed(false), 4000); return; }
            void api(`/api/crm/leads/${lead.id}`, { method: "DELETE" }).then(() => onGone?.()).catch(() => {});
          }}
          className={`inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-medium ${armed ? "bg-red-600 text-white" : "text-gray-400 hover:text-red-600"}`}
        >
          <Trash2 size={13} />
          {armed ? (data.otherLeads.length ? "Точно удалить сделку? Нажмите ещё раз" : "Удалить сделку вместе с перепиской? Нажмите ещё раз") : "Удалить сделку"}
        </button>
      </div>
      )}
    </aside>
  );
}

function TaskRow({ task, act }: { task: LeadTaskDTO; act: (fn: () => Promise<unknown>) => Promise<void> }) {
  const [closing, setClosing] = useState(false);
  const [result, setResult] = useState("");
  const overdue = new Date(task.dueAt).getTime() < useNow();
  const done = () => act(() => api(`/api/crm/tasks/${task.id}`, { method: "PATCH", body: { done: true, result } }));
  return (
    <div className={`rounded-lg border px-2.5 py-1.5 ${overdue ? "border-red-200 bg-red-50" : "border-gray-200 bg-white"}`}>
      <div className="flex items-start gap-2">
        <button type="button" onClick={() => setClosing((c) => !c)} title="Выполнить" className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border border-gray-400 text-transparent hover:border-emerald-600 hover:text-emerald-600">
          <Check size={12} />
        </button>
        <div className="min-w-0 flex-1">
          <p className="break-words text-sm text-gray-900">{task.text}</p>
          <p className={`text-xs ${overdue ? "font-medium text-red-600" : "text-gray-500"}`}>{overdue ? "Просрочено: " : ""}{fmtDateTime(task.dueAt)}</p>
        </div>
        <button type="button" onClick={() => void act(() => api(`/api/crm/tasks/${task.id}`, { method: "DELETE" }))} className="text-gray-300 hover:text-red-600" aria-label="Удалить задачу">×</button>
      </div>
      {closing && (
        <div className="mt-1.5 flex gap-1.5">
          <input autoFocus value={result} onChange={(e) => setResult(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") void done(); }} placeholder="Результат (необязательно)" className="min-w-0 flex-1 rounded-md border border-gray-300 px-2 py-1 text-xs outline-none focus:border-gray-900" />
          <button type="button" onClick={() => void done()} className="rounded-md bg-gray-900 px-2 py-1 text-xs font-medium text-white">Готово</button>
        </div>
      )}
    </div>
  );
}
