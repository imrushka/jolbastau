"use client";

import { motion } from "framer-motion";
import { useSimDispatch } from "../state/sim-context";
import { useSimLang } from "../state/use-sim-lang";
import { JourneyTimeline, type JourneyStepId } from "../components/JourneyTimeline";
import { text, layout } from "../styles";

const STEPS: JourneyStepId[] = ["certificate", "med073", "pdd", "theoryExam", "practiceExam", "license"];

export function Screen4JourneyFull() {
  const dispatch = useSimDispatch();
  const { t } = useSimLang();
  const s = t.journeyFull;

  return (
    <div className={`flex h-full flex-col ${layout.page} pb-6`}>
      <motion.h1 initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className={text.h1}>
        {s.title}
      </motion.h1>

      <div className="mt-8 flex flex-1 flex-col overflow-hidden">
        <JourneyTimeline steps={STEPS} morphGroup />
      </div>

      <div className="mt-4 flex justify-center">
        <button
          type="button"
          onClick={() => {
            dispatch({ type: "GO_TO_SCREEN", screen: "calculator" });
            dispatch({ type: "ENTER_CALCULATOR" });
          }}
          className="sim-glow rounded-2xl bg-[#7ED957] px-10 py-5 text-[22px] font-bold text-[#0B3D1F]"
        >
          {s.next}
        </button>
      </div>
    </div>
  );
}
