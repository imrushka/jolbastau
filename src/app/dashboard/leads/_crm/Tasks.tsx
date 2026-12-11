"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { TaskRowDTO } from "@/lib/crm/dto";
import { api, dayKey, ding, fmtDay, fmtTime, useLive, useMeta, useNow } from "./client";
import { useUrlParam } from "./Board";
import { LeadPanel, prefetchLead } from "./LeadPanel";
import { CrmBar } from "./Tabs";

const DAY = 86400_000;
const COLUMNS = [
  { id: "overdue", title: "Просроченные", bar: "#ef4444" },
  { id: "today", title: "На сегодня", bar: "#10b981" },
  { id: "tomorrow", title: "На завтра", bar: "#9ca3af" },
  { id: "week", title: "Ближайшие 7 дней", bar: "#9ca3af" },
  { id: "later", title: "Позже", bar: "#9ca3af" },
] as const;
type ColumnId = (typeof COLUMNS)[number]["id"];

function bucket(dueAt: string, now: number): ColumnId {
  if (new Date(dueAt).getTime() < now) return "overdue";
  const key = dayKey(dueAt);
  if (key === dayKey(new Date(now))) return "today";
  if (key === dayKey(new Date(now + DAY))) return "tomorrow";
  return key <= dayKey(new Date(now + 8 * DAY)) ? "week" : "later";
}

/** Every unfinished follow-up, grouped by when it is due. A card opens its deal. */
export function Tasks() {
  const meta = useMeta();
  const now = useNow();
  const [tasks, setTasks] = useState<TaskRowDTO[] | null>(null);
  const [mine, setMine] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useUrlParam("lead");
  const seq = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const load = useCallback(async () => {
    const id = ++seq.current;
    try {
      const r = await api<{ tasks: TaskRowDTO[] }>("/api/crm/tasks");
      if (id !== seq.current) return;
      setTasks(r.tasks);
      setError(null);
    } catch (e) {
      if (id === seq.current) setError((e as Error).message);
    }
  }, []);

  useEffect(() => {
    const first = setTimeout(() => void load(), 0);
    const poll = setInterval(() => { if (document.visibilityState === "visible") void load(); }, 30_000);
    return () => { clearTimeout(first); clearInterval(poll); if (timer.current) clearTimeout(timer.current); };
  }, [load]);

  useLive((e) => {
    if (e.kind === "settings") return;
    if (e.inbound) ding();
    // A message does not change tasks; a deal change (task added, completed, deal removed) may.
    if (e.kind === "message") return;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void load(), 250);
  });

  const shown = (tasks ?? []).filter((t) => !mine || t.assigneeId === meta?.me.id);
  const groups = new Map<ColumnId, TaskRowDTO[]>(COLUMNS.map((c) => [c.id, []]));
  for (const t of shown) groups.get(bucket(t.dueAt, now))!.push(t);

  return (
    <>
      <CrmBar>
        {tasks && <span className="hidden text-xs text-gray-500 lg:inline">Открытых задач: {shown.length}</span>}
        <div className="inline-flex rounded-lg bg-gray-100 p-0.5 text-xs font-medium">
          {([[false, "Все"], [true, "Мои"]] as const).map(([v, label]) => (
            <button key={label} type="button" onClick={() => setMine(v)} className={`rounded-md px-2.5 py-1 ${mine === v ? "bg-white shadow-sm" : "text-gray-600"}`}>{label}</button>
          ))}
        </div>
      </CrmBar>

      {error && <p className="shrink-0 bg-red-50 px-6 py-1.5 text-sm text-red-700">{error}</p>}

      <div className="flex min-h-0 flex-1 overflow-x-auto overflow-y-hidden bg-gray-100">
        {!tasks && !error && <p className="m-auto text-sm text-gray-400">Загрузка…</p>}
        {tasks && COLUMNS.map((col) => {
          const list = groups.get(col.id)!;
          return (
            <section key={col.id} className="flex h-full min-w-[250px] flex-1 flex-col border-r border-gray-200">
              <header className="shrink-0 px-3 pt-3">
                <p className="truncate text-center text-[11px] font-bold uppercase tracking-wider text-gray-700">{col.title}</p>
                <div className="mt-1.5 h-[3px] rounded-full" style={{ backgroundColor: col.bar }} />
                <p className="mt-1.5 text-center text-xs text-gray-500">{list.length}</p>
              </header>
              <div className="min-h-0 flex-1 space-y-2 overflow-y-auto px-2 pb-4 pt-2">
                {list.map((t) => (
                  <article
                    key={t.id}
                    onMouseEnter={() => prefetchLead(t.leadId)}
                    onClick={() => setOpen(t.leadId)}
                    className={`cursor-pointer rounded-xl bg-white p-2.5 shadow-sm ring-1 transition-shadow hover:shadow-md ${open === t.leadId ? "ring-2 ring-gray-900" : "ring-gray-200"}`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="min-w-0 truncate text-sm font-semibold text-gray-900">{t.leadName}</p>
                      <span className="shrink-0 text-[11px] text-gray-400">#{t.leadNumber}</span>
                    </div>
                    {t.contactName !== t.leadName && <p className="truncate text-xs text-gray-500">{t.contactName}</p>}
                    <p className={`mt-1 text-xs ${col.id === "overdue" ? "font-medium text-red-600" : col.id === "today" ? "font-medium text-emerald-700" : "text-gray-600"}`}>
                      {col.id === "today" ? "Сегодня" : fmtDay(t.dueAt)}, {fmtTime(t.dueAt)}{t.assigneeName ? <span className="font-normal text-gray-400"> · {t.assigneeName}</span> : null}
                    </p>
                    <p className="mt-1 line-clamp-3 break-words text-sm text-gray-900">{t.text}</p>
                    <p className="mt-1.5 flex items-center gap-1.5 text-[11px] text-gray-500">
                      <span className="h-2 w-2 shrink-0 rounded-full ring-1 ring-black/10" style={{ backgroundColor: t.stageColor }} />
                      <span className="truncate">{t.stageName}</span>
                    </p>
                  </article>
                ))}
                {list.length === 0 && <p className="pt-6 text-center text-xs text-gray-400">Нет задач</p>}
              </div>
            </section>
          );
        })}
      </div>

      {open && (
        <div className="fixed inset-0 z-40 flex justify-end" role="dialog" aria-modal="true">
          <button type="button" aria-label="Закрыть" className="absolute inset-0 cursor-default bg-gray-900/30" onClick={() => setOpen(null)} />
          <div className="relative h-full w-full max-w-[1080px] shadow-2xl">
            <LeadPanel leadId={open} onClose={() => setOpen(null)} onOpenLead={setOpen} onGone={() => { setOpen(null); void load(); }} />
          </div>
        </div>
      )}
    </>
  );
}
