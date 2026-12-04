"use client";

import { motion } from "framer-motion";
import { FileCheck2, GraduationCap, Car, IdCard, Flag } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useSimDispatch, useSimState } from "../../state/sim-context";
import { useSimLang } from "../../state/use-sim-lang";
import { lessonsPerWeek } from "@/lib/sim/pricing";
import { SIM_CONFIG } from "@/lib/sim/config";
import type { PriceResult } from "@/lib/sim/types";

const POINTS: { id: string; icon: LucideIcon; morph?: string }[] = [
  { id: "start", icon: Flag },
  { id: "month1", icon: Flag },
  { id: "month2", icon: Flag },
  { id: "theoryExam", icon: GraduationCap, morph: "theoryExam" },
  { id: "practiceExam", icon: Car, morph: "practiceExam" },
  { id: "license", icon: IdCard, morph: "license" },
];

const N = POINTS.length;
const pos = (i: number) => (i / (N - 1)) * 100;

const BARS: { id: "certificate" | "theory" | "pdd" | "med073" | "practiceHours"; from: number; to: number; icon: LucideIcon }[] = [
  { id: "certificate", from: 0, to: 2, icon: FileCheck2 },
  { id: "theory", from: 0, to: 1, icon: GraduationCap },
  { id: "pdd", from: 0, to: 2, icon: FileCheck2 },
  { id: "med073", from: 0, to: 3, icon: FileCheck2 },
  { id: "practiceHours", from: 1, to: 4, icon: Car },
];

export function CalculatorTimeline({ result }: { result: PriceResult }) {
  const { hoveredBarId, cart } = useSimState();
  const dispatch = useSimDispatch();
  const { t } = useSimLang();
  const s = t.calculator.timeline;
  const pointLabel: Record<string, string> = {
    start: s.start,
    month1: s.month1,
    month2: s.month2,
    theoryExam: s.theoryExam,
    practiceExam: s.practiceExam,
    license: s.license,
  };
  const { perWeek, everyNWeeks } = lessonsPerWeek(result.actualHours, SIM_CONFIG);

  return (
    <div className="rounded-[24px] border border-white/[0.08] bg-white/[0.035] px-10 pt-6 pb-5">
      <div className="relative h-20">
        {POINTS.map((p, i) => {
          const Icon = p.icon;
          return (
            <div
              key={p.id}
              className="absolute top-0 flex -translate-x-1/2 flex-col items-center gap-1.5"
              style={{ left: `${pos(i)}%` }}
            >
              <motion.span
                layoutId={p.morph ? `journey-point-${p.morph}` : undefined}
                className="flex h-11 w-11 items-center justify-center rounded-full border-2 border-[#7ED957]/70 bg-[#7ED957]/10 text-[#7ED957]"
              >
                <Icon size={18} />
              </motion.span>
              <span className="whitespace-nowrap text-[13px] font-medium text-white/70">{pointLabel[p.id]}</span>
            </div>
          );
        })}
      </div>

      <div className="relative mt-4 flex flex-col gap-2.5">
        {BARS.map((bar) => {
          const active = hoveredBarId === bar.id;
          const Icon = bar.icon;
          return (
            <div
              key={bar.id}
              className="relative h-6"
              onMouseEnter={() => dispatch({ type: "SET_HOVERED_BAR", id: bar.id })}
              onMouseLeave={() => dispatch({ type: "SET_HOVERED_BAR", id: null })}
            >
              <div
                className={`absolute top-1/2 h-2.5 -translate-y-1/2 rounded-full transition-all duration-200 ${
                  active ? "bg-[#7ED957] shadow-[0_0_18px_2px_rgba(126,217,87,0.7)]" : "bg-[#7ED957]/25"
                }`}
                style={{ left: `${pos(bar.from)}%`, width: `${pos(bar.to) - pos(bar.from)}%` }}
              />
              <div
                className={`absolute top-1/2 flex -translate-y-1/2 items-center gap-1.5 text-[13px] transition-colors ${
                  active ? "font-semibold text-[#7ED957]" : "text-white/40"
                }`}
                style={{ left: `${pos(bar.from)}%` }}
              >
                <Icon size={13} />
                <span className="whitespace-nowrap">{s.bars[bar.id]}</span>
              </div>
            </div>
          );
        })}
      </div>

      <p className="mt-3 text-center text-[14px] text-white/50">
        {cart.hours > 0
          ? perWeek > 0
            ? s.perWeek(perWeek)
            : everyNWeeks
              ? s.everyNWeeks(everyNWeeks)
              : ""
          : s.noHours}
      </p>
    </div>
  );
}
