"use client";

import { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ChevronRight, FileCheck2, Stethoscope, ListChecks, GraduationCap, Car, IdCard, Play } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useSimDispatch, useSimState } from "../state/sim-context";
import { useSimLang } from "../state/use-sim-lang";
import { SIM_CONFIG } from "@/lib/sim/config";
import { text } from "../styles";

export type JourneyStepId = "certificate" | "med073" | "pdd" | "theoryExam" | "practiceExam" | "license";

const ICONS: Record<JourneyStepId, LucideIcon> = {
  certificate: FileCheck2,
  med073: Stethoscope,
  pdd: ListChecks,
  theoryExam: GraduationCap,
  practiceExam: Car,
  license: IdCard,
};

interface JourneyTimelineProps {
  steps: JourneyStepId[];
}

export function JourneyTimeline({ steps }: JourneyTimelineProps) {
  const { activeJourneyPanel } = useSimState();
  const dispatch = useSimDispatch();
  const { t } = useSimLang();

  const activeId = steps[activeJourneyPanel] ?? steps[0];
  const activeContent = t.journeySteps[activeId];

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center justify-between">
        {steps.map((id, i) => {
          const Icon = ICONS[id];
          const isActive = i === activeJourneyPanel;
          return (
            <div key={id} className="flex flex-1 items-center">
              <button
                type="button"
                onMouseEnter={() => dispatch({ type: "SET_JOURNEY_PANEL", index: i })}
                onFocus={() => dispatch({ type: "SET_JOURNEY_PANEL", index: i })}
                className="flex flex-col items-center gap-2 outline-none"
              >
                <motion.span
                  layoutId={`journey-point-${id}`}
                  className={`relative flex h-16 w-16 items-center justify-center rounded-full border-2 transition-colors ${
                    isActive
                      ? "border-[#1C8A42] bg-[#4FCB73]/15 text-[#1C8A42]"
                      : "border-black/15 bg-black/[0.03] text-[#10231A]/55"
                  }`}
                >
                  <Icon size={26} />
                </motion.span>
                <span
                  className={`max-w-[150px] text-center text-[16px] leading-tight ${
                    isActive ? "font-semibold text-[#1C8A42]" : "text-[#10231A]/55"
                  }`}
                >
                  {t.journeySteps[id].title}
                </span>
              </button>

              {i < steps.length - 1 && (
                <div className="mx-1 flex flex-1 items-center justify-center gap-1 text-[#1C8A42]/45">
                  <ChevronRight size={16} className="sim-arrow" style={{ animationDelay: "0ms" }} />
                  <ChevronRight size={16} className="sim-arrow" style={{ animationDelay: "160ms" }} />
                  <ChevronRight size={16} className="sim-arrow" style={{ animationDelay: "320ms" }} />
                </div>
              )}
            </div>
          );
        })}
      </div>

      <AnimatePresence mode="wait">
        <motion.div
          key={activeId}
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={{ duration: 0.25 }}
          className="mt-6 flex min-h-0 flex-1 gap-8 overflow-hidden rounded-[24px] border border-black/[0.08] bg-[#F6F8F7] p-7"
        >
          <div className="flex w-[38%] shrink-0 flex-col gap-4">
            <button
              type="button"
              onClick={() => dispatch({ type: "OPEN_VIDEO", id: activeId })}
              className="sim-glow group flex aspect-video w-full flex-col items-center justify-center gap-3 rounded-2xl border border-black/10 bg-black/85"
            >
              <span className="flex h-14 w-14 items-center justify-center rounded-full border-2 border-white/50 text-white/85 group-hover:border-[#4FCB73] group-hover:text-[#4FCB73]">
                <Play size={22} fill="currentColor" />
              </span>
            </button>

            {activeId === "practiceExam" && (
              <div>
                <p className="mb-2 text-[13px] font-semibold uppercase tracking-wide text-[#10231A]/40">
                  {t.common.routeSchema}
                </p>
                <RouteSchemaImage />
              </div>
            )}
          </div>

          <div className="min-w-0 flex-1 overflow-hidden">
            <h3 className={text.h2}>{activeContent.title}</h3>
            <ul className="mt-4 space-y-3">
              {activeContent.bullets.map((b, i) => (
                <li key={i} className="flex gap-3 text-[18px] leading-snug text-[#10231A]/80">
                  <span className="mt-[8px] h-1.5 w-1.5 shrink-0 rounded-full bg-[#1C8A42]" />
                  <span>{b}</span>
                </li>
              ))}
            </ul>

            {activeId === "practiceExam" && (
              <div className="mt-6">
                <div className="grid grid-cols-2 gap-2">
                  {SIM_CONFIG.exam.exerciseIds.map((id) => (
                    <div
                      key={id}
                      className="flex items-center gap-2 rounded-lg border border-black/[0.06] bg-white px-3 py-2 text-[15px] text-[#10231A]/80"
                    >
                      <span className="h-1.5 w-1.5 rounded-full bg-[#1C8A42]" />
                      {t.exercises[id as keyof typeof t.exercises]}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </motion.div>
      </AnimatePresence>
    </div>
  );
}

function RouteSchemaImage() {
  const { t } = useSimLang();
  const [broken, setBroken] = useState(false);

  return (
    <div className="flex aspect-[16/7] w-full items-center justify-center overflow-hidden rounded-xl border border-black/10 bg-[#EFF2F0]">
      {broken ? (
        <p className="text-[15px] text-[#10231A]/40">{t.common.imageComingSoon}</p>
      ) : (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={SIM_CONFIG.images.routeSchema}
          alt=""
          className="h-full w-full object-contain"
          onError={() => setBroken(true)}
        />
      )}
    </div>
  );
}
