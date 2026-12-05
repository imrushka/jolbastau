"use client";

import { motion } from "framer-motion";
import { Gauge, Car, Timer } from "lucide-react";
import { useSimDispatch, useSimState } from "../state/sim-context";
import { useSimLang } from "../state/use-sim-lang";
import type { Experience, Transmission, Urgency } from "@/lib/sim/types";
import { text, layout } from "../styles";

export function Screen1Intro() {
  const { answers } = useSimState();
  const dispatch = useSimDispatch();
  const { t } = useSimLang();
  const s = t.screen1;

  return (
    <div className={`flex h-full flex-col ${layout.page}`}>
      <motion.p
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        className="text-[15px] font-semibold uppercase tracking-[0.18em] text-[#1C8A42]"
      >
        {s.kicker}
      </motion.p>
      <motion.h1
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.05 }}
        className={`${text.display} mt-2`}
      >
        {s.title}
      </motion.h1>

      <div className="mt-10 grid flex-1 grid-cols-3 gap-6">
        <QuestionBlock delay={0.05} icon={<Gauge size={26} />} title={s.q1}>
          <Choice active={answers.experience === "none"} onClick={() => dispatch({ type: "ANSWER", patch: { experience: "none" as Experience } })}>
            {s.q1_none}
          </Choice>
          <Choice active={answers.experience === "little"} onClick={() => dispatch({ type: "ANSWER", patch: { experience: "little" as Experience } })}>
            {s.q1_little}
          </Choice>
          <Choice active={answers.experience === "confident"} onClick={() => dispatch({ type: "ANSWER", patch: { experience: "confident" as Experience } })}>
            {s.q1_confident}
          </Choice>
        </QuestionBlock>

        <QuestionBlock delay={0.15} icon={<Car size={26} />} title={s.q2}>
          <Choice active={answers.transmission === "auto"} onClick={() => dispatch({ type: "ANSWER", patch: { transmission: "auto" as Transmission } })}>
            {s.q2_auto}
          </Choice>
          <Choice active={answers.transmission === "manual"} onClick={() => dispatch({ type: "ANSWER", patch: { transmission: "manual" as Transmission } })}>
            {s.q2_manual}
          </Choice>
        </QuestionBlock>

        <QuestionBlock delay={0.25} icon={<Timer size={26} />} title={s.q3}>
          <Choice active={answers.urgency === "asap"} onClick={() => dispatch({ type: "ANSWER", patch: { urgency: "asap" as Urgency } })}>
            {s.q3_asap}
          </Choice>
          <Choice active={answers.urgency === "noRush"} onClick={() => dispatch({ type: "ANSWER", patch: { urgency: "noRush" as Urgency } })}>
            {s.q3_noRush}
          </Choice>
        </QuestionBlock>
      </div>
    </div>
  );
}

function QuestionBlock({
  title,
  icon,
  delay,
  children,
}: {
  title: string;
  icon: React.ReactNode;
  delay: number;
  children: React.ReactNode;
}) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay, duration: 0.4, ease: "easeOut" }}
      className={`${layout.card} ${layout.cardPad} flex flex-col`}
    >
      <div className="flex items-center gap-3 text-[#1C8A42]">{icon}</div>
      <h2 className={`${text.h2} mt-3`}>{title}</h2>
      <div className="mt-6 flex flex-1 flex-col gap-3">{children}</div>
    </motion.div>
  );
}

function Choice({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`sim-glow rounded-2xl border px-6 py-5 text-left text-[22px] font-medium transition-colors ${
        active
          ? "border-[#1C8A42] bg-[#4FCB73]/[0.14] text-[#10231A]"
          : "border-black/10 bg-black/[0.02] text-[#10231A]/75"
      }`}
    >
      {children}
    </button>
  );
}
