"use client";

import { memo, useCallback, useEffect, useRef, useState } from "react";
import { AlertCircle, Check, CheckCheck, Plus, Search } from "lucide-react";
import type { BoardDTO, BoardStageDTO, LeadCardDTO } from "@/lib/crm/dto";
import { api, ding, fmtPhone, fmtShort, fmtTime, money, useLive, useNow } from "./client";
import { LeadPanel, prefetchLead } from "./LeadPanel";
import { useReadMenu } from "./ReadMenu";
import { TRIAL_STAGE } from "@/lib/lms/trial-rules";
import { Select } from "../../_ui/controls";
import { TrialPatch } from "../../_ui/trial-bits";
import { StudyPatch } from "./GroupBox";
import { TrialDialog } from "../../_ui/trial-dialog";
import { CrmBar } from "./Tabs";

/** Keeps `?lead=<id>` in the address bar in step with the open card, so Back closes it and links can be shared. */
export function useUrlParam(name: string): [string | null, (v: string | null) => void] {
  const [value, setValue] = useState<string | null>(null);
  useEffect(() => {
    const read = () => setValue(new URLSearchParams(window.location.search).get(name));
    read();
    window.addEventListener("popstate", read);
    return () => window.removeEventListener("popstate", read);
  }, [name]);
  const set = useCallback((v: string | null) => {
    const url = new URL(window.location.href);
    if (v) url.searchParams.set(name, v);
    else url.searchParams.delete(name);
    const had = new URLSearchParams(window.location.search).has(name);
    // Opening adds a history entry; switching between cards or closing replaces it.
    if (v && !had) window.history.pushState(null, "", url);
    else window.history.replaceState(null, "", url);
    setValue(v);
  }, [name]);
  return [value, set];
}

export function Board() {
  const [board, setBoard] = useState<BoardDTO | null>(null);
  const [q, setQ] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useUrlParam("lead");
  const [creating, setCreating] = useState(false);
  const [dragging, setDragging] = useState<LeadCardDTO | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [openMenu, readMenu] = useReadMenu();
  const [lostDrop, setLostDrop] = useState<{ lead: LeadCardDTO; stageId: string } | null>(null);
  const [trialFor, setTrialFor] = useState<LeadCardDTO | null>(null);
  const now = useNow();
  const seq = useRef(0);
  const query = useRef("");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const holdUntil = useRef(0);

  const load = useCallback(async () => {
    const mine = ++seq.current;
    try {
      const b = await api<BoardDTO>(`/api/crm/board?q=${encodeURIComponent(query.current)}`);
      if (mine !== seq.current) return; // a newer request is on its way
      setBoard(b);
      setError(null);
    } catch (e) {
      if (mine === seq.current) setError((e as Error).message);
    }
  }, []);

  const soon = useCallback((ms: number) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void load(), Math.max(ms, holdUntil.current - Date.now()));
  }, [load]);

  useEffect(() => {
    void load();
    // Safety net in case the live connection is blocked by a network on the way.
    const poll = setInterval(() => { if (document.visibilityState === "visible") void load(); }, 30_000);
    return () => { clearInterval(poll); if (timer.current) clearTimeout(timer.current); };
  }, [load]);

  useLive((e) => {
    if (e.kind === "settings") return;
    if (e.inbound) ding();
    soon(250);
  });

  const move = useCallback(async (lead: LeadCardDTO, stageId: string, lossReasonId?: string) => {
    if (lead.stageId === stageId && !lossReasonId) return;
    // Show the card in its new column at once; the server confirms a moment later.
    setBoard((b) => b && {
      ...b,
      stages: b.stages.map((s) => {
        if (s.id === lead.stageId && s.id !== stageId) return { ...s, leads: s.leads.filter((l) => l.id !== lead.id), count: s.count - 1, sum: s.sum - lead.budget };
        if (s.id === stageId && s.id !== lead.stageId) return { ...s, leads: [{ ...lead, stageId }, ...s.leads], count: s.count + 1, sum: s.sum + lead.budget };
        return s;
      }),
    });
    holdUntil.current = Date.now() + 400;
    try {
      await api(`/api/crm/leads/${lead.id}`, { method: "PATCH", body: { stageId, lossReasonId } });
    } catch (e) {
      // Put the card back first, then say why: reloading clears older errors.
      await load();
      setError((e as Error).message);
      return;
    }
    void load();
  }, [load]);

  const drop = (stage: BoardStageDTO) => {
    const lead = dragging;
    setDragging(null);
    setOver(null);
    if (!lead || lead.returned || lead.stageId === stage.id) return;
    if (stage.kind === "LOST") setLostDrop({ lead, stageId: stage.id });
    // «Записан на пробный» is reached by booking a trial: the card stays put until one is on the schedule.
    else if (stage.id === TRIAL_STAGE && !(lead.trial && (lead.trial.state === "UPCOMING" || lead.trial.state === "NOW"))) setTrialFor(lead);
    else void move(lead, stage.id);
  };

  const loadMore = async (stage: BoardStageDTO) => {
    try {
      const more = await api<{ leads: LeadCardDTO[]; hasMore: boolean }>(`/api/crm/board/more?stageId=${stage.id}&skip=${stage.leads.filter((l) => !l.returned).length}&q=${encodeURIComponent(query.current)}`);
      setBoard((b) => b && { ...b, stages: b.stages.map((s) => (s.id === stage.id ? { ...s, leads: [...s.leads, ...more.leads.filter((l) => !s.leads.some((x) => x.id === l.id))], hasMore: more.hasMore } : s)) });
    } catch (e) {
      setError((e as Error).message);
    }
  };

  // As in amo: «активные» are deals a manager has taken on; unsorted requests are counted apart, closed ones not at all.
  const active = board?.stages.filter((s) => s.kind === "OPEN") ?? [];
  const total = active.reduce((n, s) => n + s.count, 0);
  const sum = active.reduce((n, s) => n + s.sum, 0);
  const unsorted = board?.stages.filter((s) => s.kind === "INBOX").reduce((n, s) => n + s.count, 0) ?? 0;

  return (
    <>
      <CrmBar>
        {board && <span className="hidden text-xs text-gray-500 lg:inline">Активных сделок: {total} · {money(sum)}{unsorted > 0 ? ` · неразобранных: ${unsorted}` : ""}</span>}
        <label className="relative">
          <Search size={15} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            value={q}
            onChange={(e) => { setQ(e.target.value); query.current = e.target.value; soon(220); }}
            placeholder="Поиск: имя, телефон, № сделки"
            className="w-64 rounded-lg border border-gray-300 bg-white py-1.5 pl-8 pr-3 text-sm outline-none focus:border-gray-900"
          />
        </label>
        <button type="button" onClick={() => setCreating(true)} className="inline-flex items-center gap-1.5 rounded-lg bg-gray-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-gray-800">
          <Plus size={16} /> Сделка
        </button>
      </CrmBar>

      {error && <p className="shrink-0 bg-red-50 px-6 py-1.5 text-sm text-red-700">{error}</p>}

      <div className="flex min-h-0 flex-1 gap-0 overflow-x-auto overflow-y-hidden bg-gray-100">
        {!board && !error && <p className="m-auto text-sm text-gray-400">Загрузка…</p>}
        {board?.stages.map((stage) => (
          <section
            key={stage.id}
            onDragOver={(e) => { if (dragging) { e.preventDefault(); if (over !== stage.id) setOver(stage.id); } }}
            onDrop={(e) => { e.preventDefault(); drop(stage); }}
            className={`flex h-full w-[272px] shrink-0 flex-col border-r border-gray-200 ${over === stage.id && dragging?.stageId !== stage.id ? "bg-sky-50" : ""}`}
          >
            <header className="shrink-0 px-3 pt-3">
              <p className="truncate text-center text-[11px] font-bold uppercase tracking-wider text-gray-700" title={stage.name}>{stage.name}</p>
              <div className="mt-1.5 h-[3px] rounded-full" style={{ backgroundColor: stage.color }} />
              <p className="mt-1.5 text-center text-xs text-gray-500">{stage.count} {plural(stage.count)}{stage.sum > 0 ? ` · ${money(stage.sum)}` : ""}</p>
            </header>
            <div className="min-h-0 flex-1 space-y-2 overflow-y-auto px-2 pb-4 pt-2">
              {stage.leads.map((lead) => (
                <Card key={lead.returned ? `r-${lead.id}` : lead.id} lead={lead} selected={open === lead.id} showTask={stage.kind === "OPEN"} now={now} onOpen={setOpen} onDrag={setDragging} onMenu={openMenu} />
              ))}
              {stage.hasMore && (
                <button type="button" onClick={() => void loadMore(stage)} className="w-full rounded-lg py-1.5 text-xs font-medium text-gray-500 hover:bg-white hover:text-gray-900">
                  Показать ещё
                </button>
              )}
            </div>
          </section>
        ))}
      </div>

      {open && (
        <div className="fixed inset-0 z-40 flex justify-end" role="dialog" aria-modal="true">
          <button type="button" aria-label="Закрыть" className="absolute inset-0 cursor-default bg-black/45" onClick={() => setOpen(null)} />
          <div className="relative h-full w-full max-w-[1080px] shadow-2xl">
            <EscClose onClose={() => setOpen(null)} />
            <LeadPanel leadId={open} onClose={() => setOpen(null)} onOpenLead={setOpen} onGone={() => { setOpen(null); void load(); }} />
          </div>
        </div>
      )}

      {lostDrop && board && (
        <Modal title="Почему сделка не состоялась?" onClose={() => setLostDrop(null)}>
          <div className="flex flex-col gap-1.5">
            {board.reasons.map((r) => (
              <button key={r.id} type="button" onClick={() => { const d = lostDrop; setLostDrop(null); void move(d.lead, d.stageId, r.id); }} className="rounded-lg px-3 py-2 text-left text-sm ring-1 ring-gray-200 hover:ring-gray-900">
                {r.name}
              </button>
            ))}
            {board.reasons.length === 0 && <p className="text-sm text-gray-500">Сначала добавьте причины отказа в настройках.</p>}
          </div>
        </Modal>
      )}

      {trialFor && <TrialDialog mode={{ kind: "lead", leadId: trialFor.id, name: trialFor.contact.name }} onClose={() => setTrialFor(null)} onDone={() => void load()} />}

      {creating && board && <NewLead board={board} onClose={() => setCreating(false)} onCreated={(id) => { setCreating(false); void load(); setOpen(id); }} />}
      {readMenu}
    </>
  );
}

function plural(n: number): string {
  const a = n % 10, b = n % 100;
  return a === 1 && b !== 11 ? "сделка" : a >= 2 && a <= 4 && (b < 12 || b > 14) ? "сделки" : "сделок";
}

function EscClose({ onClose }: { onClose: () => void }) {
  useEffect(() => {
    const fn = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (e.key === "Escape" && !(t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) && !document.querySelector("[data-popover-open]")) onClose();
    };
    window.addEventListener("keydown", fn);
    return () => window.removeEventListener("keydown", fn);
  }, [onClose]);
  return null;
}

const Card = memo(function Card({ lead, selected, showTask, now, onOpen, onDrag, onMenu }: { lead: LeadCardDTO; selected: boolean; showTask: boolean; now: number; onOpen: (id: string) => void; onDrag: (l: LeadCardDTO | null) => void; onMenu: ReturnType<typeof useReadMenu>[0] }) {
  const c = lead.contact;
  const task = lead.nextTaskAt ? new Date(lead.nextTaskAt).getTime() : null;
  return (
    <article
      draggable={!lead.returned}
      onDragStart={(e) => { e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", lead.id); onDrag(lead); }}
      onDragEnd={() => onDrag(null)}
      onMouseEnter={() => prefetchLead(lead.id)}
      onClick={() => onOpen(lead.id)}
      onContextMenu={(e) => onMenu(e, { contactId: c.id, leadId: lead.id, unread: c.unread, name: c.name })}
      className={`cursor-pointer rounded-xl bg-white p-2.5 shadow-sm ring-1 transition-shadow hover:shadow-md ${selected ? "ring-2 ring-gray-900" : c.unread > 0 ? "ring-emerald-400" : "ring-gray-200"}`}
    >
      <div className="flex items-start justify-between gap-2">
        <p className="min-w-0 truncate text-sm font-semibold text-gray-900">{lead.name}</p>
        <span className="shrink-0 text-[11px] text-gray-400">{fmtShort(c.lastMessageAt ?? lead.activityAt)}</span>
      </div>
      <p className="truncate text-xs text-gray-500">{c.name !== lead.name ? `${c.name} · ` : ""}{fmtPhone(c.phone)}</p>
      {lead.returned && (
        <p className={`mt-1 inline-block rounded-full px-2 py-0.5 text-[10px] font-semibold ${lead.returned.kind === "WON" ? "bg-emerald-100 text-emerald-800" : "bg-gray-200 text-gray-700"}`} title="Сделка этого клиента закрыта. Откройте карточку, чтобы ответить или начать новую сделку.">
          Сделка закрыта · {lead.returned.stageName}
        </p>
      )}
      {c.lastMessageText && (
        <p className={`mt-1 flex items-center gap-1 text-xs ${c.unread > 0 ? "font-medium text-gray-900" : "text-gray-500"}`}>
          {c.lastMessageOut && (c.lastMessageStatus === "FAILED" ? <AlertCircle size={12} className="shrink-0 text-red-600" /> : <CheckCheck size={12} className={`shrink-0 ${c.lastMessageStatus === "READ" ? "text-sky-500" : "text-gray-400"}`} />)}
          <span className="truncate">{c.lastMessageText}</span>
          {c.unread > 0 && <span className="ml-auto shrink-0 rounded-full bg-emerald-500 px-1.5 text-[10px] font-bold leading-4 text-white">{c.unread}</span>}
        </p>
      )}
      {lead.study && !lead.returned && (
        <p className="mt-1 flex flex-wrap items-center gap-1 text-[11px] text-gray-600">
          <StudyPatch state={lead.study.state} small />
          {lead.study.text && <span className="truncate">{lead.study.text}</span>}
        </p>
      )}
      {lead.trial && !lead.returned && (lead.trial.state === "DONE" ? (
        // The client came to the trial: said in plain words, so «Принимают решение» reads at a glance.
        <p className="mt-1 flex flex-wrap items-center gap-1 text-[11px]">
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-1.5 text-[10px] font-semibold leading-4 text-emerald-800" title="Клиент был на пробном уроке">
            <Check size={10} strokeWidth={3} /> Был на пробном · {fmtShort(lead.trial.startsAt)}
          </span>
        </p>
      ) : lead.trial.state === "PENDING" ? (
        // The time has passed and nobody has said how it ended: the card asks for the mark.
        <p className="mt-1 flex flex-wrap items-center gap-1 text-[11px]">
          <span className="inline-flex items-center rounded-full bg-amber-400 px-1.5 text-[10px] font-bold leading-4 text-amber-950" title="Время пробного прошло. Откройте карточку и отметьте: был или не пришёл.">
            Отметьте: был или не пришёл
          </span>
          <span className="text-gray-600">пробный {fmtShort(lead.trial.startsAt)}</span>
        </p>
      ) : (
        <p className="mt-1 flex flex-wrap items-center gap-1 text-[11px] text-gray-600">
          <TrialPatch small state={lead.trial.state} reschedules={lead.trial.reschedules} />
          <span>пробный {fmtShort(lead.trial.startsAt)}{lead.trial.state === "UPCOMING" ? `, ${fmtTime(lead.trial.startsAt)}` : ""}{lead.trial.state === "NO_SHOW" && lead.trial.noShowReason === "WARNED" ? " · предупреждал" : ""}</span>
        </p>
      ))}
      {!lead.trial && lead.stageId === TRIAL_STAGE && !lead.returned && <p className="mt-1 text-[11px] font-medium text-amber-700">● Пробный не назначен</p>}
      <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px]">
        {showTask ? (
          task === null ? <span className="font-medium text-red-600">● Нет задач</span>
          : task < now ? <span className="font-medium text-red-600">● Задача просрочена</span>
          : <span className="text-gray-500">● Задача: {fmtShort(lead.nextTaskAt)}</span>
        ) : <span />}
        {lead.budget > 0 && <span className="font-medium text-gray-700">{money(lead.budget)}</span>}
      </div>
      {lead.tags.length > 0 && (
        <div className="mt-1 flex flex-wrap gap-1">
          {lead.tags.slice(0, 4).map((t) => <span key={t} className="rounded-full bg-gray-100 px-1.5 text-[10px] text-gray-600">{t}</span>)}
        </div>
      )}
    </article>
  );
});

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true">
      <button type="button" aria-label="Закрыть" className="absolute inset-0 cursor-default bg-black/45" onClick={onClose} />
      <div className="relative w-full max-w-sm rounded-2xl bg-white p-5 shadow-2xl">
        <h2 className="mb-3 text-base font-semibold">{title}</h2>
        {children}
        <button type="button" onClick={onClose} className="mt-3 text-xs text-gray-500 hover:text-gray-900">Отмена</button>
      </div>
    </div>
  );
}

function NewLead({ board, onClose, onCreated }: { board: BoardDTO; onClose: () => void; onCreated: (id: string) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const stages = board.stages.filter((s) => s.kind === "OPEN");
  const input = "w-full rounded-lg border border-gray-300 px-3 py-2 text-sm outline-none focus:border-gray-900";
  return (
    <Modal title="Новая сделка" onClose={onClose}>
      <form
        className="flex flex-col gap-2.5"
        onSubmit={async (e) => {
          e.preventDefault();
          const fd = new FormData(e.currentTarget);
          setBusy(true);
          setError(null);
          try {
            const r = await api<{ id: string }>("/api/crm/leads", { body: { contactName: fd.get("contactName"), phone: fd.get("phone"), budget: Number(fd.get("budget")) || 0, stageId: fd.get("stageId") } });
            onCreated(r.id);
          } catch (err) {
            setError((err as Error).message);
            setBusy(false);
          }
        }}
      >
        <input name="contactName" autoFocus placeholder="Имя клиента" className={input} />
        <input name="phone" required inputMode="tel" placeholder="Телефон WhatsApp: +7 707 123 45 67" className={input} />
        <input name="budget" inputMode="numeric" placeholder="Бюджет, ₸ (необязательно)" className={input} />
        <Select name="stageId" defaultValue={stages[0]?.id} className={input} aria-label="Этап" search={false} options={stages.map((s) => ({ value: s.id, label: s.name }))} />
        {error && <p className="text-sm text-red-600">{error}</p>}
        <button type="submit" disabled={busy} className="rounded-lg bg-gray-900 px-3 py-2 text-sm font-medium text-white disabled:opacity-50">{busy ? "Создаём…" : "Создать"}</button>
      </form>
    </Modal>
  );
}
