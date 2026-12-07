"use client";

import { motion } from "framer-motion";
import { useSimLang } from "../state/use-sim-lang";
import { JourneyTimeline, type JourneyStepId } from "../components/JourneyTimeline";
import { text, layout } from "../styles";

const STEPS: JourneyStepId[] = ["certificate", "med073", "pdd", "theoryExam", "practiceExam", "license"];

export function Screen2Journey() {
  const { t } = useSimLang();

  return (
    <div className={`flex h-full flex-col ${layout.page}`}>
      <motion.h1 initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className={text.h1}>
        {t.journey.title}
      </motion.h1>

      <div className="mt-8 flex min-h-0 flex-1 flex-col">
        <JourneyTimeline steps={STEPS} />
      </div>
    </div>
  );
}
