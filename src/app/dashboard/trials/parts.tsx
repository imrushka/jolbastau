"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { Pencil } from "lucide-react";
import { deleteAvailability, updateAvailability } from "../_actions/roster";
import { cancelTrialAction, handOverAction, setTrialOutcomeAction, setTrialTeacherAction, trialTeachers, undoTrialAction } from "../_actions/trials";
import { CANCEL_REASONS, canReschedule, NO_SHOW_REASONS, type NoShowReason, type TrialState } from "@/lib/lms/trial-rules";
import { Select, TimeInput } from "../_ui/controls";
import { Field } from "../_ui/ui";
import { toast } from "../_ui/toast";
import { TrialDialog, TrialPicker, type PickedSlot } from "../_ui/trial-dialog";

const TABS = [
  { href: "/dashboard/trials", label: "Список" },
  { href: "/dashboard/trials/roster", label: "График и свободное время" },
];

export function TrialTabs() {
  const pathname = usePathname();
  return (
    <nav className="mb-5 inline-flex rounded-xl bg-gray-100 p-1">
      {TABS.map((t) => (
        <Link key={t.href} href={t.href} className={`rounded-lg px-3.5 py-1.5 text-sm font-medium ${pathname === t.href ? "bg-white text-gray-900 shadow-sm" : "text-gray-600 hover:text-gray-900"}`}>
          {t.label}
        </Link>
      ))}
    </nav>
  );
}

type Student = { id: string; name: string };

/** «Записать на пробный» without a deal: an existing student or a walk-in. */
export function BookButton({ students, studentId }: { students: Student[]; studentId?: string | null }) {
  const [open, setOpen] = useState(!!studentId);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="rounded-lg bg-gray-900 px-4 py-2 text-sm font-medium text-white hover:bg-gray-800">+ Записать на пробный</button>
      {open && <TrialDialog mode={{ kind: "free", students, studentId }} onClose={() => setOpen(false)} />}
    </>
  );
}

/** The week of number tiles on the roster page; a tile opens the booking window on that time. */
export function RosterHeat({ branchId, students, stamp }: { branchId: string; students: Student[]; /** Changes whenever the roster on the page does, so the tiles are read again. */ stamp: string }) {
  const [branch, setBranch] = useState<string | null>(branchId);
  const [slot, setSlot] = useState<PickedSlot | null>(null);
  const [reload, setReload] = useState(0);
  return (
    <>
      <TrialPicker branchId={branch} onBranch={setBranch} picked={slot} onPick={setSlot} reload={`${stamp}|${reload}`} />
      {slot && <TrialDialog mode={{ kind: "free", students }} start={slot} onClose={() => setSlot(null)} onDone={() => setReload((n) => n + 1)} />}
    </>
  );
}

const btn = "rounded-lg px-2.5 py-1 text-xs font-medium ring-1 transition-colors [@media(pointer:coarse)]:px-3 [@media(pointer:coarse)]:py-2";

/** What can be done with one trial in the list: say how it ended, reschedule, cancel with a reason, give to another teacher. */
export function TrialRowActions({ id, state, name, was, branchId, replaced, canEdit, noReason = false }: {
  id: string; state: TrialState; name: string; was: string; branchId: string;
  /** A no-show nobody has explained yet: the row asks whether the client had warned. */
  noReason?: boolean;
  /** Already replaced by a later entry, or its deal is closed: nothing to do here. */
  replaced: boolean; canEdit: boolean;
}) {
  const [dialog, setDialog] = useState(false);
  const [menu, setMenu] = useState<"cancel" | "teacher" | "absent" | null>(null);
  const [note, setNote] = useState("");
  const [teachers, setTeachers] = useState<{ id: string; name: string }[] | null>(null);
  const [busy, setBusy] = useState(false);
  if (!canEdit || replaced) return null;

  const cancel = async (code: string) => {
    setBusy(true);
    const r = await cancelTrialAction({ lessonId: id, reason: code, note }).catch(() => ({ error: "Нет связи с сервером" }) as const);
    setBusy(false);
    if (r.error) return toast(r.error, { tone: "error" });
    setMenu(null);
    setNote("");
    const undo = "undo" in r ? r.undo : undefined;
    toast(("text" in r && r.text) || "Пробный отменён", { undo: undo ? () => undoTrialAction(undo) : undefined });
  };
  const openTeachers = () => {
    setMenu("teacher");
    setTeachers(null);
    trialTeachers(id).then(setTeachers).catch(() => setTeachers([]));
  };
  // A trial has no attendance card and the clock does not close it: the manager says how it ended.
  const outcome = async (to: "HELD" | "NO_SHOW", reason: NoShowReason | null = null) => {
    setBusy(true);
    const r = await setTrialOutcomeAction({ lessonId: id, outcome: to, reason }).catch(() => ({ error: "Нет связи с сервером" }) as const);
    setBusy(false);
    if (r.error) return toast(r.error, { tone: "error" });
    setMenu(null);
    const prev = "prev" in r ? r.prev : undefined;
    toast(("text" in r && r.text) || "Готово", { undo: prev ? () => setTrialOutcomeAction({ lessonId: id, outcome: prev.outcome, reason: prev.reason }) : undefined });
  };
  const giveTo = async (teacherId: string) => {
    setBusy(true);
    const r = await setTrialTeacherAction({ lessonId: id, teacherId }).catch(() => ({ error: "Нет связи с сервером" }) as const);
    setBusy(false);
    setMenu(null);
    toast(r.error ?? ("text" in r ? r.text : undefined) ?? "Готово", { tone: r.error ? "error" : "ok" });
  };

  return (
    <div className="flex min-w-36 flex-col items-end gap-1 max-xl:items-start">
      <div className="flex flex-wrap justify-end gap-1 max-xl:justify-start">
        {canReschedule(state) && (
          <button type="button" onClick={() => setDialog(true)} className={`${btn} ${state === "UPCOMING" ? "bg-white text-gray-700 ring-gray-300 hover:ring-gray-900" : "bg-gray-900 text-white ring-gray-900 hover:bg-gray-800"}`}>Перенести</button>
        )}
        {(state === "PENDING" || state === "NOW") && <button type="button" disabled={busy} onClick={() => void outcome("HELD")} className={`${btn} bg-emerald-600 text-white ring-emerald-600 hover:bg-emerald-700`}>Был на пробном</button>}
        {(state === "PENDING" || state === "NOW" || state === "DONE") && <button type="button" disabled={busy} onClick={() => setMenu(menu === "absent" ? null : "absent")} className={`${btn} bg-white text-red-700 ring-red-200 hover:ring-red-600`}>Не пришёл</button>}
        {state === "NO_SHOW" && <button type="button" disabled={busy} onClick={() => void outcome("HELD")} className={`${btn} bg-white text-gray-700 ring-gray-300 hover:ring-gray-900`}>Всё-таки был</button>}
        {state === "NO_SHOW" && noReason && <button type="button" disabled={busy} onClick={() => setMenu(menu === "absent" ? null : "absent")} className={`${btn} bg-white text-gray-700 ring-gray-300 hover:ring-gray-900`}>Предупреждал?</button>}
        {state === "UPCOMING" && <button type="button" onClick={() => (menu === "teacher" ? setMenu(null) : openTeachers())} className={`${btn} bg-white text-gray-700 ring-gray-300 hover:ring-gray-900`}>Преподаватель</button>}
        {state === "UPCOMING" && <button type="button" onClick={() => setMenu(menu === "cancel" ? null : "cancel")} className={`${btn} bg-white text-red-700 ring-red-200 hover:ring-red-600`}>Отменить</button>}
      </div>
      {menu === "absent" && (
        <div className="flex w-56 flex-col gap-1 rounded-xl bg-gray-50 p-2 text-left ring-1 ring-gray-200">
          <p className="text-xs font-medium text-gray-700">Клиент предупреждал, что не придёт?</p>
          {NO_SHOW_REASONS.map(([code, label]) => (
            <button key={code} type="button" disabled={busy} onClick={() => void outcome("NO_SHOW", code)} className="rounded-lg bg-white px-2.5 py-1.5 text-left text-sm ring-1 ring-gray-200 hover:ring-gray-900">{label}</button>
          ))}
        </div>
      )}
      {menu === "cancel" && (
        <div className="flex w-56 flex-col gap-1 rounded-xl bg-gray-50 p-2 text-left ring-1 ring-gray-200">
          <p className="text-xs font-medium text-gray-700">Почему отменяем?</p>
          {CANCEL_REASONS.filter(([c]) => c !== "OTHER").map(([code, label]) => (
            <button key={code} type="button" disabled={busy} onClick={() => void cancel(code)} className="rounded-lg bg-white px-2.5 py-1.5 text-left text-sm ring-1 ring-gray-200 hover:ring-gray-900">{label}</button>
          ))}
          <div className="flex gap-1">
            <input value={note} onChange={(e) => setNote(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && note.trim()) void cancel("OTHER"); }} placeholder="Другая причина…" className="min-w-0 flex-1 rounded-lg border border-gray-300 bg-white px-2.5 py-1.5 text-sm outline-none focus:border-gray-900" />
            <button type="button" disabled={busy || !note.trim()} onClick={() => void cancel("OTHER")} className="rounded-lg bg-gray-900 px-2.5 text-xs font-medium text-white disabled:opacity-40">OK</button>
          </div>
        </div>
      )}
      {menu === "teacher" && (
        <div className="w-56 rounded-xl bg-gray-50 p-2 text-left ring-1 ring-gray-200">
          {teachers === null ? <p className="text-xs text-gray-500">Смотрим, кто свободен…</p> : teachers.length === 0 ? <p className="text-xs text-gray-600">В это время больше никто не свободен по графику. Перенесите пробный на другое время.</p> : (
            <Select value="" onChange={(v) => v && void giveTo(v)} search={false} disabled={busy} className="w-full rounded-lg border border-gray-300 bg-white px-2.5 py-1.5 text-sm outline-none focus:border-gray-900" options={[{ value: "", label: "Передать преподавателю…" }, ...teachers.map((t) => ({ value: t.id, label: t.name }))]} />
          )}
        </div>
      )}
      {dialog && <TrialDialog mode={{ kind: "reschedule", fromId: id, name, was, branchId }} onClose={() => setDialog(false)} />}
    </div>
  );
}

/** Before taking a teacher off the roster: give their booked trials to whoever is free then. */
export function HandOverButton({ teacherId, branchId, count }: { teacherId: string; branchId: string; count: number }) {
  const [busy, setBusy] = useState(false);
  if (count === 0) return null;
  return (
    <button
      type="button"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        const r = await handOverAction({ teacherId, branchId }).catch(() => ({ error: "Нет связи с сервером" }) as const);
        setBusy(false);
        toast(r.error ?? ("text" in r ? r.text : undefined) ?? "Готово", { tone: r.error ? "error" : "ok", ms: 8000 });
      }}
      className="rounded-lg bg-white px-2.5 py-1 text-xs font-medium text-gray-700 ring-1 ring-gray-300 hover:ring-gray-900 disabled:opacity-50"
      title="Каждый пробный этого преподавателя получит первый свободный коллега по очереди"
    >
      {busy ? "Передаём…" : "Передать пробные другим"}
    </button>
  );
}

/** One weekly window of a teacher. A tap on the hours opens them for editing; ✕ removes the window. */
export function WindowChip({ id, day, start, end, from, to, canEdit }: { id: string; day: string; start: string; end: string; from: string; to: string; canEdit: boolean }) {
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const failed = { error: "Нет связи с сервером" };

  const save = async (startTime: string, endTime: string, undoable: boolean) => {
    const fd = new FormData();
    fd.set("id", id);
    fd.set("startTime", startTime);
    fd.set("endTime", endTime);
    setBusy(true);
    const r = await updateAvailability(null, fd).catch(() => failed);
    setBusy(false);
    if (r?.error) return toast(r.error, { tone: "error", ms: 12000 });
    setEditing(false);
    if (startTime === start && endTime === end) return;
    toast(`${day}: ${startTime}–${endTime}`, {
      undo: undoable
        ? async () => {
            const b = new FormData();
            b.set("id", id);
            b.set("startTime", start);
            b.set("endTime", end);
            const u = await updateAvailability(null, b).catch(() => failed);
            return u?.error ? { error: u.error } : { text: `${day}: снова ${start}–${end}` };
          }
        : undefined,
    });
  };
  const remove = async () => {
    setBusy(true);
    const fd = new FormData();
    fd.set("id", id);
    const r = await deleteAvailability(null, fd).catch(() => failed);
    setBusy(false);
    if (r?.error) toast(r.error, { tone: "error", ms: 12000 });
  };

  if (editing) {
    return (
      <form
        className={`flex basis-full flex-wrap items-end gap-3 rounded-xl bg-emerald-50 p-3 ring-1 ring-emerald-200 ${busy ? "opacity-60" : ""}`}
        onSubmit={(e) => {
          e.preventDefault();
          const fd = new FormData(e.currentTarget);
          void save(String(fd.get("startTime") ?? ""), String(fd.get("endTime") ?? ""), true);
        }}
      >
        <b className="self-center text-sm font-semibold text-emerald-900">{day}</b>
        <div className="grid w-72 max-w-full grid-cols-2 gap-2">
          <Field label="С"><TimeInput name="startTime" required defaultValue={start} from={from} to={to} /></Field>
          <Field label="До"><TimeInput name="endTime" required defaultValue={end} from={from} to={to} /></Field>
        </div>
        <button type="submit" disabled={busy} className="rounded-lg bg-gray-900 px-3 py-2 text-sm font-medium text-white hover:bg-gray-700">Сохранить</button>
        <button type="button" onClick={() => setEditing(false)} className="rounded-lg px-3 py-2 text-sm font-medium text-gray-600 hover:text-gray-900">Отмена</button>
      </form>
    );
  }
  const label = <span data-window={`${day} ${start}–${end}`}><b className="font-semibold">{day}</b> {start}–{end}</span>;
  return (
    <span className={`inline-flex items-center gap-1 rounded-lg bg-emerald-50 py-1 pl-2.5 text-sm text-emerald-900 ring-1 ring-emerald-200 ${canEdit ? "pr-1" : "pr-2.5"} ${busy ? "opacity-50" : ""}`}>
      {canEdit ? (
        <button type="button" onClick={() => setEditing(true)} title="Изменить часы" className="inline-flex items-center gap-1.5 rounded-md hover:underline [@media(pointer:coarse)]:py-1">
          {label}
          <Pencil size={12} className="text-emerald-600" aria-hidden />
        </button>
      ) : label}
      {canEdit && <button type="button" disabled={busy} onClick={() => void remove()} aria-label="Убрать окно" className="flex h-6 w-6 items-center justify-center rounded-md text-emerald-700 hover:bg-emerald-200 hover:text-red-700 [@media(pointer:coarse)]:h-8 [@media(pointer:coarse)]:w-8">✕</button>}
    </span>
  );
}
