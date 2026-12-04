"use client";

import { useSimDispatch } from "../state/sim-context";
import { useSimLang } from "../state/use-sim-lang";

export function ExamPause() {
  const dispatch = useSimDispatch();
  const { t } = useSimLang();

  return (
    <div className="flex h-full flex-col items-center justify-center gap-10">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/logo.png" alt="" width={140} height={140} className="rounded-2xl opacity-90" />
      <h1 className="text-[48px] font-bold text-white/90">{t.examPause.title}</h1>
      <button
        type="button"
        onClick={() => dispatch({ type: "GO_TO_SCREEN", screen: "result" })}
        className="rounded-xl border-2 border-white/25 px-6 py-3 text-[18px] text-white/70 hover:bg-white/10"
      >
        {t.examPause.finish}
      </button>
    </div>
  );
}
