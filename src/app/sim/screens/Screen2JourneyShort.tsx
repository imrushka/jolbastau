"use client";

import { useSimDispatch, useSimState } from "../state/sim-context";
import { useSimLang } from "../state/use-sim-lang";
import { SIM_CONFIG } from "@/lib/sim/config";

const STEP_KEYS = ["certificate", "med073", "theoryExam", "practiceExam", "license"] as const;

export function Screen2JourneyShort() {
  const { openPopoverId } = useSimState();
  const dispatch = useSimDispatch();
  const { t } = useSimLang();
  const s = t.screen2;
  const popupOpen = openPopoverId === "step4";

  return (
    <div className="relative flex h-full flex-col px-16 pb-10 pt-28">
      <h1 className="text-[56px] font-bold">{s.title}</h1>

      <div className="mt-14 flex items-center justify-between">
        {STEP_KEYS.map((key, i) => {
          const isPractice = key === "practiceExam";
          return (
            <div key={key} className="flex flex-1 flex-col items-center text-center">
              <button
                type="button"
                onClick={() => isPractice && dispatch({ type: "OPEN_POPOVER", id: "step4" })}
                className={`flex h-20 w-20 items-center justify-center rounded-full text-[26px] font-bold ${
                  isPractice ? "cursor-pointer bg-[#7ED957] text-[#0B3D1F] ring-4 ring-[#7ED957]/40" : "bg-white/15 text-white"
                }`}
              >
                {i + 1}
              </button>
              <p className={`mt-3 max-w-[200px] text-[20px] ${isPractice ? "font-semibold text-[#7ED957]" : "text-white/80"}`}>
                {s.steps[key]}
              </p>
              {isPractice && <p className="mt-1 max-w-[200px] text-[16px] text-white/60">{s.today}</p>}
              {i < STEP_KEYS.length - 1 && (
                <div className="sim-dashed-line absolute h-0.5" style={{ width: `${100 / STEP_KEYS.length}%`, left: `${((i + 1) * 100) / STEP_KEYS.length - 100 / STEP_KEYS.length / 2}%`, top: 164 }} />
              )}
            </div>
          );
        })}
      </div>

      <div className="mt-10 flex justify-center gap-10 text-[20px] text-white/80">
        <span>{s.facts.locations}</span>
        <span>·</span>
        <span>{s.facts.routes}</span>
        <span>·</span>
        <span>{s.facts.exercises}</span>
        <span>·</span>
        <span>{s.facts.duration}</span>
      </div>

      <p className="mx-auto mt-10 max-w-3xl text-center text-[22px] text-white/70">{s.footer}</p>

      <div className="mt-auto flex justify-center pb-4">
        <button
          type="button"
          onClick={() => dispatch({ type: "GO_TO_SCREEN", screen: "examPause" })}
          className="rounded-2xl bg-[#7ED957] px-12 py-6 text-[30px] font-bold text-[#0B3D1F] hover:bg-[#8fe66b]"
        >
          {s.start}
        </button>
      </div>

      {popupOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-10" onClick={() => dispatch({ type: "CLOSE_POPOVER" })}>
          <div
            className="max-h-[85vh] w-full max-w-4xl overflow-y-auto sim-scroll-none rounded-2xl border border-white/15 bg-[#0f2e1c] p-10"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between">
              <h2 className="text-[34px] font-bold">{s.popup.title}</h2>
              <button type="button" onClick={() => dispatch({ type: "CLOSE_POPOVER" })} className="text-[28px] text-white/60 hover:text-white">
                ×
              </button>
            </div>

            <button
              type="button"
              onClick={() => dispatch({ type: "OPEN_VIDEO", id: "practiceExam" })}
              className="mt-6 flex aspect-video w-full items-center justify-center rounded-xl bg-black/40 hover:bg-black/60"
            >
              <span className="flex h-16 w-16 items-center justify-center rounded-full border-2 border-white/50 text-[28px]">▶</span>
            </button>

            <div className="mt-6 space-y-3 text-[20px] text-white/85">
              <p>{s.popup.p1}</p>
              <p>{s.popup.p2}</p>
              <p>{s.popup.p3}</p>
              <p>{s.popup.p4}</p>
            </div>

            <h3 className="mt-8 text-[24px] font-semibold">{s.popup.exercisesTitle}</h3>
            <ul className="mt-3 grid grid-cols-2 gap-3 text-[20px] text-white/85">
              {SIM_CONFIG.exam.exerciseIds.map((id) => (
                <li key={id} className="flex items-center gap-2 rounded-lg bg-white/5 px-4 py-3">
                  <span className="text-[#7ED957]">●</span>
                  {t.exercises[id as keyof typeof t.exercises]}
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </div>
  );
}
