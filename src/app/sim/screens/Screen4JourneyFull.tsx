"use client";

import { useSimDispatch, useSimState } from "../state/sim-context";
import { useSimLang } from "../state/use-sim-lang";

const STEP_KEYS = ["certificate", "med073", "pdd", "theoryExam", "practiceExam", "license"] as const;

export function Screen4JourneyFull() {
  const { activeJourneyPanel } = useSimState();
  const dispatch = useSimDispatch();
  const { t } = useSimLang();
  const s = t.journeyFull;
  const activeKey = STEP_KEYS[activeJourneyPanel] ?? STEP_KEYS[0];
  const activeStep = s.steps[activeKey];
  const paragraphs = Object.entries(activeStep)
    .filter(([key]) => key !== "title")
    .map(([, value]) => value);

  return (
    <div className="flex h-full flex-col px-16 pb-8 pt-28">
      <h1 className="text-[48px] font-bold">{s.title}</h1>

      <div className="mt-8 flex items-center justify-between">
        {STEP_KEYS.map((key, i) => (
          <button
            key={key}
            type="button"
            onClick={() => dispatch({ type: "SET_JOURNEY_PANEL", index: i })}
            className="flex flex-1 flex-col items-center"
          >
            <span
              className={`flex h-16 w-16 items-center justify-center rounded-full text-[22px] font-bold ${
                i === activeJourneyPanel ? "bg-[#7ED957] text-[#0B3D1F]" : "bg-white/15 text-white"
              }`}
            >
              {i + 1}
            </span>
            <span
              className={`mt-2 max-w-[160px] text-center text-[18px] ${
                i === activeJourneyPanel ? "font-semibold text-[#7ED957]" : "text-white/70"
              }`}
            >
              {s.steps[key].title}
            </span>
          </button>
        ))}
      </div>

      <div className="mt-6 flex flex-1 gap-8 overflow-hidden rounded-2xl bg-white/5 p-8">
        <button
          type="button"
          onClick={() => dispatch({ type: "OPEN_VIDEO", id: activeKey })}
          className="flex aspect-video w-[42%] shrink-0 items-center justify-center rounded-xl bg-black/40 hover:bg-black/60"
        >
          <span className="flex h-16 w-16 items-center justify-center rounded-full border-2 border-white/50 text-[28px]">▶</span>
        </button>

        <div className="sim-scroll-none flex-1 overflow-y-auto pr-2">
          <h2 className="text-[30px] font-semibold">{activeStep.title}</h2>
          <ul className="mt-4 space-y-3 text-[20px] leading-snug text-white/85">
            {paragraphs.map((p, i) => (
              <li key={i} className="flex gap-3">
                <span className="text-[#7ED957]">●</span>
                <span>{p}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>

      <div className="mt-6 flex justify-center">
        <button
          type="button"
          onClick={() => {
            dispatch({ type: "GO_TO_SCREEN", screen: "calculator" });
            dispatch({ type: "ENTER_CALCULATOR" });
          }}
          className="rounded-2xl bg-[#7ED957] px-12 py-5 text-[26px] font-bold text-[#0B3D1F] hover:bg-[#8fe66b]"
        >
          {s.next}
        </button>
      </div>
    </div>
  );
}
