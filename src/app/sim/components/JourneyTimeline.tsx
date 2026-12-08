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
          className="relative mt-6 flex min-h-0 flex-1 gap-8 overflow-hidden rounded-[24px] border border-black/[0.08] bg-[#F6F8F7] p-7"
        >
          <div className="flex w-[38%] shrink-0 flex-col gap-4">
            {activeId === "practiceExam" ? (
              <RouteMaps title={t.common.routeSchema} hint={t.common.tapToZoom} images={SIM_CONFIG.images.practiceRoutes} />
            ) : (
              <StepVisual
                key={activeId}
                image={STEP_IMAGES[activeId]}
                alt={activeContent.title}
                onPlay={() => dispatch({ type: "OPEN_VIDEO", id: activeId })}
              />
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

/** Steps that show a document photo instead of a video. */
const STEP_IMAGES: Partial<Record<JourneyStepId, StepImage>> = {
  certificate: { src: SIM_CONFIG.images.certificate },
  med073: { src: SIM_CONFIG.images.med073 },
  pdd: { src: SIM_CONFIG.images.pdd },
  theoryExam: { src: SIM_CONFIG.images.theoryExam },
  // Portrait photo: crop to a square around the face and the licence cards.
  license: { src: SIM_CONFIG.images.license, crop: "object-cover object-[center_32%] aspect-square" },
};

type StepImage = { src: string; crop?: string };

/** The step's photo if it has one (and the file exists), otherwise the video button. */
function StepVisual({ image, alt, onPlay }: { image?: StepImage; alt: string; onPlay: () => void }) {
  const [broken, setBroken] = useState(false);
  if (image && !broken) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={image.src}
        alt={alt}
        onError={() => setBroken(true)}
        className={`max-h-[440px] w-full rounded-2xl border border-black/10 bg-white shadow-[0_12px_30px_-16px_rgba(16,35,26,0.35)] ${image.crop ?? "object-contain"}`}
      />
    );
  }
  return (
    <button
      type="button"
      onClick={onPlay}
      className="sim-glow group flex aspect-video w-full flex-col items-center justify-center gap-3 rounded-2xl border border-black/10 bg-black/85"
    >
      <span className="flex h-14 w-14 items-center justify-center rounded-full border-2 border-white/50 text-white/85 group-hover:border-[#4FCB73] group-hover:text-[#4FCB73]">
        <Play size={22} fill="currentColor" />
      </span>
    </button>
  );
}

/** Route maps of the driving ground; tap one to enlarge it over the panel. */
function RouteMaps({ title, hint, images }: { title: string; hint: string; images: string[] }) {
  const [zoomed, setZoomed] = useState<string | null>(null);
  return (
    <div>
      <p className="mb-2 text-[13px] font-semibold uppercase tracking-wide text-[#10231A]/40">{title}</p>
      <div className="grid grid-cols-2 gap-3">
        {images.map((src) => (
          <button
            key={src}
            type="button"
            onClick={() => setZoomed(src)}
            className="overflow-hidden rounded-xl border border-black/10 bg-white shadow-sm transition-transform hover:scale-[1.02]"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={src} alt="" className="aspect-square w-full object-cover" />
          </button>
        ))}
      </div>
      <p className="mt-2 text-[13px] text-[#10231A]/45">{hint}</p>

      <AnimatePresence>
        {zoomed && (
          <motion.button
            type="button"
            onClick={() => setZoomed(null)}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="absolute inset-0 z-20 flex items-center justify-center bg-[#F6F8F7]/95 p-4"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={zoomed} alt="" className="h-full w-auto rounded-xl border border-black/10 object-contain shadow-lg" />
          </motion.button>
        )}
      </AnimatePresence>
    </div>
  );
}
