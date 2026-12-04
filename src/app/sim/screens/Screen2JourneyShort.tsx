"use client";

import { motion } from "framer-motion";
import { useSimDispatch } from "../state/sim-context";
import { useSimLang } from "../state/use-sim-lang";
import { JourneyTimeline, type JourneyStepId } from "../components/JourneyTimeline";
import { text, layout } from "../styles";

const STEPS: JourneyStepId[] = ["certificate", "med073", "theoryExam", "practiceExam", "license"];

export function Screen2JourneyShort() {
  const dispatch = useSimDispatch();
  const { t } = useSimLang();
  const s = t.screen2;

  return (
    <div className={`flex h-full flex-col ${layout.page} pb-6`}>
      <motion.h1 initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className={text.h1}>
        {s.title}
      </motion.h1>

      <div className="mt-2 flex items-center gap-2 text-[14px] text-white/50">
        <span>{s.facts.locations}</span>
        <span>·</span>
        <span>{s.facts.routes}</span>
        <span>·</span>
        <span>{s.facts.exercises}</span>
        <span>·</span>
        <span>{s.facts.duration}</span>
        <span className="ml-2 rounded-full bg-[#7ED957]/15 px-3 py-1 text-[13px] font-semibold text-[#7ED957]">
          {s.today}
        </span>
      </div>

      <div className="mt-6 flex flex-1 flex-col overflow-hidden">
        <JourneyTimeline steps={STEPS} emphasize="practiceExam" />
      </div>

      <div className="mt-4 flex items-center justify-between gap-6">
        <p className="max-w-xl text-[15px] text-white/55">{s.footer}</p>
        <button
          type="button"
          onClick={() => dispatch({ type: "GO_TO_SCREEN", screen: "journeyFull" })}
          className="sim-glow shrink-0 rounded-2xl bg-[#7ED957] px-10 py-5 text-[22px] font-bold text-[#0B3D1F]"
        >
          {s.start}
        </button>
      </div>
    </div>
  );
}
