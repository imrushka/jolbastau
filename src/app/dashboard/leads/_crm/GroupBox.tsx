"use client";

import { useCallback, useEffect, useState } from "react";
import type { GroupBoxDTO, WishDTO } from "@/lib/lms/group-pool";
import { LANG_LABEL, PATTERN_KEYS, PATTERNS, STUDY_LABEL, wishError, type DayPattern, type StudyState, type WishLang } from "@/lib/lms/group-match";
import { minutesToTime, timeToMinutes } from "@/lib/lms/time";
import { Select, TimeInput } from "../../_ui/controls";
import { toast } from "../../_ui/toast";
import { api } from "./client";

const STUDY_TONE: Record<StudyState, string> = {
  LOOKING: "bg-violet-100 text-violet-800",
  WAITING: "bg-sky-100 text-sky-800",
  STUDYING: "bg-emerald-100 text-emerald-800",
  PAUSED: "bg-amber-100 text-amber-800",
};

/** The patch that says where a person stands with their theory group — on deal cards and in the deal itself. */
export function StudyPatch({ state, small = false, title }: { state: StudyState; small?: boolean; title?: string }) {
  return <span title={title} className={`inline-flex items-center rounded-full font-semibold ${small ? "px-1.5 text-[10px] leading-4" : "px-2 py-0.5 text-xs"} ${STUDY_TONE[state]}`}>{STUDY_LABEL[state]}</span>;
}

const chip = (on: boolean) => `rounded-lg px-2.5 py-1 text-xs font-medium ring-1 transition-colors ${on ? "bg-gray-900 text-white ring-gray-900" : "bg-white text-gray-700 ring-gray-300 hover:ring-gray-900"}`;
const POOL_TONE = { READY: "text-emerald-700", NEED_PREPAY: "text-amber-700", WAITING: "text-gray-600" } as const;
const LANGS: WishLang[] = ["ANY", "RU", "KK"];

/**
 * «Группа» in a deal: where the client stands, and — while they have no seat — the hours that suit them.
 * The same ticks are the filter and the wish: as the manager marks what the client says, the box shows
 * the groups that suit, how little is missing for the others, and who is already waiting for the same time.
 */
export function GroupBox({ leadId, rev, closedLost, saleHref }: { leadId: string; /** Changes when the deal changes: the box re-reads itself. */ rev: string; closedLost: boolean; saleHref: string }) {
  const [box, setBox] = useState<GroupBoxDTO | null>(null);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<WishDTO | null>(null);
  const [match, setMatch] = useState<GroupBoxDTO["match"]>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => api<GroupBoxDTO>(`/api/crm/leads/${leadId}/group`).then(setBox).catch(() => {}), [leadId]);
  useEffect(() => { void load(); }, [load, rev]);

  // The match for what is being typed, a moment after the last change.
  const key = draft && !wishError(draft) ? `branch=${draft.branchId}&days=${draft.days.join(",")}&from=${draft.fromMin}&to=${draft.toMin}&lang=${draft.lang}` : "";
  useEffect(() => {
    if (!editing || !key) return;
    let live = true;
    const t = setTimeout(() => {
      api<GroupBoxDTO>(`/api/crm/leads/${leadId}/group?${key}`).then((b) => { if (live) setMatch(b.match); }).catch(() => {});
    }, 250);
    return () => { live = false; clearTimeout(t); };
  }, [editing, key, leadId]);

  if (!box || !box.applicable || box.branches.length === 0) return null;
  if (closedLost && !box.state) return null;

  const start = () => {
    setDraft(box.wish ?? { branchId: box.branches[0].id, days: [], fromMin: 9 * 60, toMin: 21 * 60, lang: "ANY", note: null });
    setMatch(box.wish ? box.match : null);
    setError(null);
    setEditing(true);
  };
  const post = async (payload: Record<string, unknown>) => {
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ message: string | null; box: GroupBoxDTO }>(`/api/crm/leads/${leadId}/group`, { body: payload });
      setBox(r.box);
      return r;
    } catch (e) {
      setError((e as Error).message);
      return null;
    } finally {
      setBusy(false);
    }
  };
  const save = async () => {
    if (!draft) return;
    const bad = wishError(draft);
    if (bad) { setError(bad); return; }
    if (await post({ op: "save", wish: draft })) { setEditing(false); toast("Пожелания по группе сохранены"); }
  };
  const drop = async () => {
    const was = box.wish;
    if (!was || !(await post({ op: "drop" }))) return;
    setEditing(false);
    toast("Пожелания по группе сняты", { undo: async () => ((await post({ op: "save", wish: was })) ? { text: "Пожелания возвращены" } : { error: "Не получилось вернуть" }) });
  };
  const place = async (groupId: string, name: string) => {
    const r = await post({ op: "place", groupId });
    if (!r) return;
    setEditing(false);
    toast(r.message ?? `Записан(а) в «${name}»`, { ms: 8000, undo: async () => ((await post({ op: "unplace", groupId })) ? { text: "Запись в группу отменена" } : { error: "Не получилось отменить" }) });
  };

  const seated = box.current && (box.state === "WAITING" || box.state === "STUDYING");
  const shown = editing ? match : box.match;
  const patch = (d: Partial<WishDTO>) => setDraft((w) => (w ? { ...w, ...d } : w));
  const toggle = (p: DayPattern) => draft && patch({ days: draft.days.includes(p) ? draft.days.filter((x) => x !== p) : PATTERN_KEYS.filter((x) => x === p || draft.days.includes(x)) });

  return (
    <div className="border-b border-gray-100 px-4 py-2.5">
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-400">Группа</p>
        {box.state && <StudyPatch state={box.state} />}
      </div>

      {box.current && (
        <p className="text-sm">
          {box.groupLink ? <a href={`/dashboard/groups/${box.current.id}`} className="font-medium text-gray-900 hover:underline">{box.current.name}</a> : <span className="font-medium text-gray-900">{box.current.name}</span>}
          <span className="text-gray-600"> · {box.current.text}</span>
          <span className="block text-xs text-gray-500">{box.current.when}</span>
        </p>
      )}

      {!seated && !editing && (
        <>
          {box.wish ? (
            <p className="text-sm text-gray-900">{box.wishText}{box.wish.note && <span className="block text-xs text-gray-500">{box.wish.note}</span>}</p>
          ) : (
            <p className="text-xs text-gray-500">{box.state === "PAUSED" ? "Вышел из группы. Запишите, когда ему удобно продолжить." : box.paid ? "Оплата есть, а группы нет. Запишите, когда клиенту удобно." : "Спросите, какие дни и часы удобны: увидите подходящие группы и тех, кто ждёт то же время."}</p>
          )}
          {!box.paid && box.wish && <p className="mt-0.5 text-xs text-amber-700">Без предоплаты: в наборе виден, но группу не открывает и место не занимает.</p>}
          {shown && <Match match={shown} paid={box.paid} busy={busy} onPlace={place} saleHref={saleHref} />}
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            <button type="button" onClick={start} className="rounded-lg border border-gray-300 px-2.5 py-1 text-xs font-medium text-gray-700 hover:bg-gray-50">{box.wish ? "Изменить пожелания" : "Подобрать группу"}</button>
            {box.wish && <button type="button" disabled={busy} onClick={() => void drop()} className="rounded-lg px-2.5 py-1 text-xs font-medium text-gray-500 hover:bg-gray-100">Снять</button>}
          </div>
        </>
      )}

      {!seated && editing && draft && (
        <div className="rounded-xl border border-gray-200 bg-gray-50 p-2.5">
          <p className="mb-1 text-xs font-medium text-gray-600">Какие дни подходят</p>
          <div className="flex flex-wrap gap-1.5">
            {PATTERN_KEYS.map((p) => <button key={p} type="button" aria-pressed={draft.days.includes(p)} onClick={() => toggle(p)} className={chip(draft.days.includes(p))}>{PATTERNS[p].label}</button>)}
          </div>
          <p className="mb-1 mt-2 text-xs font-medium text-gray-600">В какие часы может</p>
          <div className="flex items-center gap-1.5 text-xs text-gray-600">
            с <TimeInput aria-label="Может с" value={minutesToTime(draft.fromMin)} onChange={(v) => patch({ fromMin: timeToMinutes(v) })} from="07:00" to="22:00" className="w-24 rounded-lg border border-gray-300 bg-white px-2 py-1 text-xs" />
            до <TimeInput aria-label="Может до" value={minutesToTime(draft.toMin)} onChange={(v) => patch({ toMin: timeToMinutes(v) })} from="08:00" to="23:30" className="w-24 rounded-lg border border-gray-300 bg-white px-2 py-1 text-xs" />
          </div>
          <p className="mb-1 mt-2 text-xs font-medium text-gray-600">Язык обучения</p>
          <div className="flex flex-wrap gap-1.5">
            {LANGS.map((l) => <button key={l} type="button" aria-pressed={draft.lang === l} onClick={() => patch({ lang: l })} className={chip(draft.lang === l)}>{l === "ANY" ? "Любой" : LANG_LABEL[l][0].toUpperCase() + LANG_LABEL[l].slice(1)}</button>)}
          </div>
          {box.branches.length > 1 && (
            <>
              <p className="mb-1 mt-2 text-xs font-medium text-gray-600">Филиал</p>
              <Select aria-label="Филиал" value={draft.branchId} onChange={(v) => patch({ branchId: v })} options={box.branches.map((b) => ({ value: b.id, label: b.name }))} className="w-full rounded-lg border border-gray-300 bg-white px-2 py-1 text-left text-xs" />
            </>
          )}
          <input value={draft.note ?? ""} onChange={(e) => patch({ note: e.target.value })} maxLength={300} placeholder="Заметка: с какого числа, до какого ждёт…" className="mt-2 w-full rounded-lg border border-gray-300 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-gray-900" />

          {draft.days.length === 0 ? <p className="mt-2 text-xs text-gray-500">Отметьте дни — покажу подходящие группы.</p> : shown && <Match match={shown} paid={box.paid} busy={busy} onPlace={place} saleHref={saleHref} />}
          {error && <p className="mt-2 text-xs font-medium text-red-600">{error}</p>}
          <div className="mt-2 flex flex-wrap gap-1.5">
            <button type="button" disabled={busy} onClick={() => void save()} className="rounded-lg bg-gray-900 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-gray-800 disabled:opacity-50">{box.wish ? "Сохранить" : "Нет подходящей — записать пожелания"}</button>
            <button type="button" onClick={() => { setEditing(false); setError(null); }} className="rounded-lg px-2.5 py-1.5 text-xs font-medium text-gray-500 hover:bg-gray-100">Отмена</button>
          </div>
        </div>
      )}
      {!editing && error && <p className="mt-1 text-xs font-medium text-red-600">{error}</p>}
    </div>
  );
}

function Match({ match, paid, busy, onPlace, saleHref }: { match: NonNullable<GroupBoxDTO["match"]>; paid: boolean; busy: boolean; onPlace: (groupId: string, name: string) => void; saleHref: string }) {
  const nothing = match.groups.length === 0 && match.tips.length === 0 && !match.pool && match.poolTips.length === 0;
  return (
    <div className="mt-2 flex flex-col gap-1.5" data-group-match>
      {match.groups.length > 0 && <p className="text-[11px] font-semibold uppercase tracking-wide text-emerald-700">Подходят</p>}
      {match.groups.map((g) => (
        <div key={g.id} className="rounded-lg bg-white px-2.5 py-1.5 ring-1 ring-emerald-200">
          <p className="text-sm font-medium text-gray-900">{g.name} <span className="font-normal text-gray-600">· {g.text}</span></p>
          <p className="text-xs text-gray-500">{g.when}</p>
          {paid
            ? <button type="button" disabled={busy} onClick={() => onPlace(g.id, g.name)} className="mt-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-emerald-700 disabled:opacity-50">Записать в группу</button>
            : <p className="mt-1 text-xs text-amber-700">Место занимается после предоплаты — <a href={saleHref} className="font-medium underline">оформить продажу</a></p>}
        </div>
      ))}
      {match.groups.length === 0 && <p className="text-xs text-gray-500">Готовой группы под это время нет.</p>}
      {match.tips.length > 0 && <p className="mt-0.5 text-[11px] font-semibold uppercase tracking-wide text-amber-700">Можно предложить</p>}
      {match.tips.map((t) => (
        <div key={t.groupId} className="rounded-lg bg-amber-50 px-2.5 py-1.5 ring-1 ring-amber-200">
          <p className="text-xs font-medium text-amber-900">{t.text}</p>
          <p className="text-xs text-gray-600">{t.then}</p>
        </div>
      ))}
      {(match.pool || match.poolTips.length > 0) && <p className="mt-0.5 text-[11px] font-semibold uppercase tracking-wide text-gray-500">Набор новой группы</p>}
      {match.pool && (
        <div className="rounded-lg bg-white px-2.5 py-1.5 ring-1 ring-gray-200">
          <p className={`text-xs font-medium ${POOL_TONE[match.pool.state]}`}>{match.pool.text}</p>
          <p className="text-xs text-gray-600">{match.pool.where}</p>
        </div>
      )}
      {match.poolTips.map((t) => (
        <div key={t.text} className="rounded-lg bg-white px-2.5 py-1.5 ring-1 ring-gray-200">
          <p className="text-xs font-medium text-gray-900">{t.text}</p>
          <p className="text-xs text-gray-600">{t.then}</p>
        </div>
      ))}
      {nothing ? null : !match.pool && match.poolTips.length === 0 && match.groups.length === 0 && <p className="text-xs text-gray-500">С таким же временем пока никто не ждёт.</p>}
    </div>
  );
}
