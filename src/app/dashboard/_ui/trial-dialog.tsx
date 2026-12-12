"use client";

/**
 * Booking a trial: a week of availability as number tiles (how many more trials fit at that
 * time — free rostered teachers × free trial rooms), and a short form beside it. The same
 * window books from a chat or the funnel, reschedules, and books a walk-in from «Пробные».
 * It only proposes: the server checks everything again under the schedule lock.
 */
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { bookTrialAction, rescheduleTrialAction, trialWeek, undoTrialAction, type ActionResult, type TrialWeek } from "../_actions/trials";
import { minutesToTime, timeToMinutes } from "@/lib/lms/time";
import { TRIAL_MINUTES } from "@/lib/lms/schedule";
import { Select, dayLabel } from "./controls";
import { toast } from "./toast";

const HEAT = ["", "bg-emerald-100 text-emerald-900 hover:bg-emerald-200", "bg-emerald-300 text-emerald-950 hover:bg-emerald-400", "bg-emerald-500 text-white hover:bg-emerald-600"];
const field = "w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm outline-none transition-colors focus:border-gray-900";

export interface PickedSlot {
  branchId: string;
  date: string;
  time: string;
  teachers: { id: string; name: string }[];
  room: string;
}

/** The week grid. `picked` is highlighted; `onPick` gets the tile with who is free then. */
export function TrialPicker({ branchId, onBranch, picked, onPick, reload = 0 }: {
  branchId: string | null;
  onBranch: (id: string) => void;
  picked: PickedSlot | null;
  onPick: (slot: PickedSlot) => void;
  /** Change it to re-read availability (after a booking). */
  reload?: number | string;
}) {
  const [date, setDate] = useState<string | null>(null);
  const key = `${branchId ?? ""}|${date ?? ""}|${reload}`;
  const [loaded, setLoaded] = useState<{ key: string; week: TrialWeek | null; error: string | null } | null>(null);
  useEffect(() => {
    let stale = false;
    trialWeek({ branchId, date })
      .then((r) => {
        if (stale) return;
        if ("error" in r) return setLoaded({ key, week: null, error: r.error });
        setLoaded({ key, week: r, error: null });
        if (r.branchId !== branchId) onBranch(r.branchId);
      })
      .catch(() => !stale && setLoaded({ key, week: null, error: "Нет связи с сервером" }));
    return () => {
      stale = true;
    };
    // `key` stands for branch + week + reload.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const week = loaded?.week ?? null;
  const loading = loaded?.key !== key;
  if (!week) return <p className={`rounded-xl px-3 py-10 text-center text-sm ${loaded?.error ? "bg-red-50 text-red-700" : "text-gray-400"}`}>{loaded?.error ?? "Загружаем свободное время…"}</p>;

  const days = week.days.filter((d) => !d.closed);
  const shift = (n: number) => {
    const d = new Date(`${week.monday}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() + n);
    setDate(d.toISOString().slice(0, 10));
  };
  const total = Object.values(week.cells).reduce((n, c) => n + c.count, 0);
  const nav = "rounded-lg border border-gray-300 bg-white p-1.5 text-gray-700 hover:bg-gray-50 disabled:opacity-40";

  return (
    <div className={loading ? "opacity-60 transition-opacity" : "transition-opacity"}>
      <div className="mb-2 flex flex-wrap items-center gap-2">
        {week.branches.length > 1 && (
          <Select value={week.branchId} onChange={onBranch} aria-label="Филиал" search={false} className="w-40 rounded-lg border border-gray-300 bg-white px-2.5 py-1.5 text-sm outline-none focus:border-gray-900" options={week.branches.map((b) => ({ value: b.id, label: b.name }))} />
        )}
        {week.branches.length === 1 && <span className="text-sm font-medium text-gray-700">{week.branches[0].name}</span>}
        <div className="ml-auto flex items-center gap-1">
          <button type="button" onClick={() => shift(-7)} disabled={week.monday <= week.today} aria-label="Предыдущая неделя" className={nav}><ChevronLeft size={16} /></button>
          <button type="button" onClick={() => setDate(null)} className="rounded-lg border border-gray-300 bg-white px-2.5 py-1 text-sm hover:bg-gray-50">Эта неделя</button>
          <button type="button" onClick={() => shift(7)} aria-label="Следующая неделя" className={nav}><ChevronRight size={16} /></button>
        </div>
      </div>
      {week.notice ? (
        <p className="rounded-xl bg-amber-50 px-3 py-3 text-sm text-amber-900">{week.notice}</p>
      ) : (
        <div className="max-sm:overflow-x-auto">
          <table className="w-full border-separate border-spacing-1 text-center text-xs">
            <thead>
              <tr>
                <th className="sticky top-0 z-10 w-12 bg-white" />
                {days.map((d) => (
                  <th key={d.date} className={`sticky top-0 z-10 min-w-11 rounded-md px-1 py-1.5 font-semibold ${d.date === week.today ? "bg-gray-900 text-white" : "bg-white text-gray-700"}`}>{d.label}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {week.rows.map((m) => (
                <tr key={m}>
                  <td className={`pr-1 text-right tabular-nums ${m % 60 === 0 ? "font-medium text-gray-600" : "text-gray-300"}`}>{minutesToTime(m)}</td>
                  {days.map((d) => {
                    const time = minutesToTime(m);
                    const cell = week.cells[`${d.date}T${time}`];
                    if (!cell) return <td key={d.date} className={`h-8 rounded-md ${m % 60 === 0 ? "bg-gray-50" : ""}`} />;
                    const on = picked?.date === d.date && picked.time === time && picked.branchId === week.branchId;
                    return (
                      <td key={d.date} className="h-8 p-0">
                        <button
                          type="button"
                          onClick={() => onPick({ branchId: week.branchId, date: d.date, time, teachers: cell.teachers, room: cell.room })}
                          title={`${d.label}, ${time} — мест: ${cell.count}\nПо очереди: ${cell.teachers.map((t) => t.name).join(", ")}\nАудитория: ${cell.room}`}
                          className={`flex h-8 w-full items-center justify-center rounded-md font-semibold transition-transform active:scale-95 ${HEAT[Math.min(cell.count, 3)]} ${on ? "ring-2 ring-gray-900 ring-offset-1" : ""}`}
                        >
                          {cell.count}
                        </button>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="mt-2 text-xs text-gray-500">
        Число — сколько пробных ещё можно поставить на это время: свободные преподаватели по графику и свободные аудитории для пробных.
        {total === 0 && !week.notice && " На этой неделе свободных мест нет — посмотрите следующую."}
      </p>
    </div>
  );
}

export type TrialDialogMode =
  /** From a deal: the contact, or somebody they bring (their own deal is created). */
  | { kind: "lead"; leadId: string; name: string; /** The contact is already booked: this entry is for somebody they bring. */ friend?: boolean }
  /** A new entry in place of a cancelled or missed one. */
  | { kind: "reschedule"; fromId: string; name: string; was: string; branchId: string }
  /** Without a deal: an existing student or a walk-in. */
  | { kind: "free"; students: { id: string; name: string }[]; studentId?: string | null };

export function TrialDialog({ mode, start, onClose, onDone }: { mode: TrialDialogMode; start?: PickedSlot | null; onClose: () => void; onDone?: (r: ActionResult) => void }) {
  const [host, setHost] = useState<Element | null>(null);
  const mark = useRef<HTMLSpanElement>(null);
  const [branchId, setBranchId] = useState<string | null>(mode.kind === "reschedule" ? mode.branchId : (start?.branchId ?? null));
  const [slot, setSlot] = useState<PickedSlot | null>(start ?? null);
  const [teacherId, setTeacherId] = useState("");
  const [who, setWho] = useState<"self" | "other">(mode.kind === "lead" && mode.friend ? "other" : "self");
  const [studentId, setStudentId] = useState(mode.kind === "free" ? (mode.studentId ?? "") : "");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);

  // The window lives inside the app shell so it keeps the app's font and theme.
  useEffect(() => {
    const t = setTimeout(() => setHost(mark.current?.closest("[data-app]") ?? document.body), 0);
    return () => clearTimeout(t);
  }, []);
  useEffect(() => {
    const fn = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !document.querySelector("[data-popover-open]:not([data-dialog])")) {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", fn, true);
    return () => window.removeEventListener("keydown", fn, true);
  }, [onClose]);

  const submitRef = useRef<HTMLButtonElement>(null);
  const pickSlot = (s: PickedSlot) => {
    setSlot(s);
    setTeacherId("");
    setError(null);
    // On a narrow screen the form sits under the grid: bring the button into view.
    if (!window.matchMedia("(min-width: 1024px)").matches) setTimeout(() => submitRef.current?.scrollIntoView({ block: "end", behavior: "smooth" }), 60);
  };

  const needPerson = (mode.kind === "lead" && who === "other") || (mode.kind === "free" && !studentId);
  const end = slot ? minutesToTime(timeToMinutes(slot.time) + TRIAL_MINUTES) : "";
  const ready = !!slot && !busy && (!needPerson || name.trim().length >= 2);

  const submit = async () => {
    if (!slot || busy) return;
    setBusy(true);
    setError(null);
    const at = { branchId: slot.branchId, date: slot.date, time: slot.time, teacherId: teacherId || null };
    let r: ActionResult;
    try {
      r = mode.kind === "reschedule"
        ? await rescheduleTrialAction({ fromId: mode.fromId, ...at })
        : await bookTrialAction({
            ...at,
            notes,
            leadId: mode.kind === "lead" ? mode.leadId : null,
            other: mode.kind === "lead" && who === "other" ? { name, phone } : null,
            studentId: mode.kind === "free" ? studentId || null : null,
            newStudent: mode.kind === "free" && !studentId ? { name, phone } : null,
          });
    } catch {
      r = { error: "Нет связи с сервером — пробный не записан" };
    }
    setBusy(false);
    if (r.error) {
      setError(r.error);
      setSlot(null);
      setReload((n) => n + 1); // the tile may have been taken a moment ago
      return;
    }
    const undo = r.undo;
    toast(r.text ?? "Готово", { undo: undo ? () => undoTrialAction(undo) : undefined });
    onDone?.(r);
    onClose();
  };

  const title = mode.kind === "reschedule" ? `Перенос пробного · ${mode.name}` : mode.kind === "lead" ? `Запись на пробный · ${mode.name}` : "Запись на пробный";

  return (
    <>
      <span ref={mark} hidden />
      {host && createPortal(
        <div data-popover-open data-dialog className="fixed inset-0 z-[160] flex items-end justify-center bg-black/40 sm:items-center sm:p-4" onPointerDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
          <div role="dialog" aria-modal="true" aria-label={title} className="jb-pop flex max-h-[94dvh] w-full max-w-5xl flex-col overflow-hidden rounded-t-2xl bg-white text-gray-900 shadow-2xl sm:rounded-2xl">
            <div className="flex items-start gap-3 border-b border-gray-200 px-5 py-3.5">
              <div className="min-w-0 flex-1">
                <h2 className="truncate text-base font-semibold">{title}</h2>
                <p className="text-xs text-gray-500">{mode.kind === "reschedule" ? `Было: ${mode.was}. Старая запись останется в списке с пометкой.` : "30 минут · один преподаватель и один человек · нажмите на время"}</p>
              </div>
              <button type="button" onClick={onClose} aria-label="Закрыть" className="rounded-lg p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-900"><X size={18} /></button>
            </div>
            <div className="grid min-h-0 flex-1 gap-5 overflow-y-auto p-5 lg:grid-cols-[minmax(0,1fr)_300px] lg:grid-rows-[minmax(0,1fr)] lg:overflow-hidden">
              <div className="min-h-0 lg:overflow-y-auto lg:pr-1">
                <TrialPicker branchId={branchId} onBranch={(id) => { setBranchId(id); setSlot(null); setTeacherId(""); }} picked={slot} onPick={pickSlot} reload={reload} />
              </div>
              <div className="flex min-h-0 flex-col gap-3 lg:overflow-y-auto">
                {mode.kind === "lead" && (
                  <div>
                    <p className="mb-1 text-xs font-medium text-gray-600">Кто придёт</p>
                    <div className="grid grid-cols-2 gap-1 rounded-lg bg-gray-100 p-1 text-sm font-medium">
                      <button type="button" onClick={() => setWho("self")} className={`truncate rounded-md px-2 py-1.5 ${who === "self" ? "bg-white shadow-sm" : "text-gray-600"}`}>{mode.name}</button>
                      <button type="button" onClick={() => setWho("other")} className={`rounded-md px-2 py-1.5 ${who === "other" ? "bg-white shadow-sm" : "text-gray-600"}`}>Другой человек</button>
                    </div>
                    {who === "other" && <p className="mt-1.5 text-xs text-gray-500">Друг, ребёнок, супруг: у него будет своя сделка в этом же чате и своя запись — пробные не пересекутся.</p>}
                  </div>
                )}
                {mode.kind === "free" && (
                  <label className="flex flex-col gap-1">
                    <span className="text-xs font-medium text-gray-600">Кто придёт</span>
                    <Select value={studentId} onChange={setStudentId} className={field} options={[{ value: "", label: "Новый человек" }, ...mode.students.map((s) => ({ value: s.id, label: s.name }))]} />
                  </label>
                )}
                {needPerson && (
                  <>
                    <label className="flex flex-col gap-1"><span className="text-xs font-medium text-gray-600">Имя</span><input value={name} onChange={(e) => setName(e.target.value)} autoFocus className={field} placeholder="Имя Фамилия" /></label>
                    <label className="flex flex-col gap-1"><span className="text-xs font-medium text-gray-600">Телефон (если есть)</span><input value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" className={field} placeholder="+7 700 000 00 00" /></label>
                  </>
                )}
                <div className={`rounded-xl border px-3.5 py-3 text-sm ${slot ? "border-gray-900 bg-white" : "border-dashed border-gray-300 text-gray-500"}`}>
                  {slot ? (
                    <>
                      <p className="font-semibold">{dayLabel(slot.date)} · {slot.time}–{end}</p>
                      <p className="text-xs text-gray-500">Аудитория: {slot.room}</p>
                    </>
                  ) : "Выберите время в таблице"}
                </div>
                {slot && (
                  <label className="flex flex-col gap-1">
                    <span className="text-xs font-medium text-gray-600">Преподаватель</span>
                    <Select value={teacherId} onChange={setTeacherId} search={false} className={field} options={[{ value: "", label: `По очереди — ${slot.teachers[0]?.name ?? "—"}` }, ...slot.teachers.slice(1).map((t) => ({ value: t.id, label: t.name }))]} />
                  </label>
                )}
                {mode.kind !== "reschedule" && (
                  <label className="flex flex-col gap-1"><span className="text-xs font-medium text-gray-600">Комментарий</span><input value={notes} onChange={(e) => setNotes(e.target.value)} className={field} /></label>
                )}
                {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
                <button ref={submitRef} type="button" onClick={() => void submit()} disabled={!ready} className="mt-auto shrink-0 scroll-mb-3 rounded-lg bg-gray-900 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-gray-800 disabled:cursor-not-allowed disabled:opacity-40">
                  {busy ? "Записываем…" : slot ? `${mode.kind === "reschedule" ? "Перенести" : "Записать"} на ${slot.time}, ${dayLabel(slot.date).split(",")[1]?.trim() ?? ""}` : mode.kind === "reschedule" ? "Перенести" : "Записать"}
                </button>
              </div>
            </div>
          </div>
        </div>,
        host,
      )}
    </>
  );
}
