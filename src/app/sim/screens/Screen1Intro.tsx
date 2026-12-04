"use client";

import { useSimDispatch, useSimState } from "../state/sim-context";
import { useSimLang } from "../state/use-sim-lang";
import { BigButton } from "../components/ui/BigButton";
import type { Experience, Transmission, Urgency } from "@/lib/sim/types";

export function Screen1Intro() {
  const { answers } = useSimState();
  const dispatch = useSimDispatch();
  const { t } = useSimLang();
  const s = t.screen1;

  return (
    <div className="flex h-full flex-col px-16 pb-10 pt-28">
      <h1 className="text-[56px] font-bold">{s.title}</h1>

      <div className="mt-6 grid flex-1 grid-cols-2 grid-rows-2 gap-6">
        <QuestionBlock title={s.q1}>
          <BigButton size="md" active={answers.experience === "none"} onClick={() => dispatch({ type: "ANSWER", patch: { experience: "none" as Experience } })}>
            {s.q1_none}
          </BigButton>
          <BigButton size="md" active={answers.experience === "little"} onClick={() => dispatch({ type: "ANSWER", patch: { experience: "little" as Experience } })}>
            {s.q1_little}
          </BigButton>
          <BigButton size="md" active={answers.experience === "confident"} onClick={() => dispatch({ type: "ANSWER", patch: { experience: "confident" as Experience } })}>
            {s.q1_confident}
          </BigButton>
        </QuestionBlock>

        <QuestionBlock title={s.q2}>
          <BigButton size="md" active={answers.transmission === "auto"} onClick={() => dispatch({ type: "ANSWER", patch: { transmission: "auto" as Transmission } })}>
            {s.q2_auto}
          </BigButton>
          <BigButton size="md" active={answers.transmission === "manual"} onClick={() => dispatch({ type: "ANSWER", patch: { transmission: "manual" as Transmission } })}>
            {s.q2_manual}
          </BigButton>
        </QuestionBlock>

        <QuestionBlock title={s.q3}>
          <BigButton size="md" active={answers.urgency === "asap"} onClick={() => dispatch({ type: "ANSWER", patch: { urgency: "asap" as Urgency } })}>
            {s.q3_asap}
          </BigButton>
          <BigButton size="md" active={answers.urgency === "3months"} onClick={() => dispatch({ type: "ANSWER", patch: { urgency: "3months" as Urgency } })}>
            {s.q3_3months}
          </BigButton>
          <BigButton size="md" active={answers.urgency === "noRush"} onClick={() => dispatch({ type: "ANSWER", patch: { urgency: "noRush" as Urgency } })}>
            {s.q3_noRush}
          </BigButton>
        </QuestionBlock>

        <QuestionBlock title={s.q4} hint={s.q4_hint}>
          <BigButton size="md" active={answers.have.none} onClick={() => dispatch({ type: "TOGGLE_HAVE", key: "none" })}>
            {s.q4_none}
          </BigButton>
          <BigButton size="md" active={answers.have.certificate} onClick={() => dispatch({ type: "TOGGLE_HAVE", key: "certificate" })}>
            {s.q4_certificate}
          </BigButton>
          <BigButton size="md" active={answers.have.med073} onClick={() => dispatch({ type: "TOGGLE_HAVE", key: "med073" })}>
            {s.q4_med073}
          </BigButton>
          <BigButton size="md" active={answers.have.theoryPassed} onClick={() => dispatch({ type: "TOGGLE_HAVE", key: "theoryPassed" })}>
            {s.q4_theoryPassed}
          </BigButton>
        </QuestionBlock>
      </div>
    </div>
  );
}

function QuestionBlock({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col rounded-2xl bg-white/5 p-6">
      <h2 className="text-[30px] font-semibold">{title}</h2>
      {hint && <p className="mt-1 text-[18px] text-white/60">{hint}</p>}
      <div className="mt-4 flex flex-1 flex-wrap items-start gap-3">{children}</div>
    </div>
  );
}
