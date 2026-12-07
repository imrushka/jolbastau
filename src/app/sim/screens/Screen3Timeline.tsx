"use client";

import { useState } from "react";
import { motion } from "framer-motion";
import { FileCheck2, GraduationCap, Car, IdCard, Flag, ListChecks, Stethoscope } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useSimState } from "../state/sim-context";
import { useSimLang } from "../state/use-sim-lang";
import { computePrice, lessonsPerWeek } from "@/lib/sim/pricing";
import { SIM_CONFIG } from "@/lib/sim/config";
import { text, layout } from "../styles";

const POINTS: { id: string; icon: LucideIcon; morph?: boolean }[] = [
  { id: "start", icon: Flag },
  { id: "month1", icon: Flag },
  { id: "month2", icon: Flag },
  { id: "theoryExam", icon: GraduationCap, morph: true },
  { id: "practiceExam", icon: Car, morph: true },
  { id: "license", icon: IdCard, morph: true },
];

const N = POINTS.length;
const pos = (i: number) => (i / (N - 1)) * 100;

/** Segments between consecutive points that last roughly a month. Indices into POINTS. */
const APPROX_MONTH_SEGMENTS: [number, number][] = [
  [2, 3],
  [3, 4],
];

type BarId = "certificate" | "theory" | "pdd" | "med073" | "practiceHours";

const BARS: { id: BarId; from: number; to: number; icon: LucideIcon }[] = [
  { id: "certificate", from: 0, to: 2, icon: FileCheck2 },
  { id: "theory", from: 0, to: 1, icon: GraduationCap },
  { id: "pdd", from: 0, to: 2, icon: ListChecks },
  { id: "med073", from: 0, to: 3, icon: Stethoscope },
  { id: "practiceHours", from: 1, to: 4, icon: Car },
];

const LABEL_COL = "w-[300px] shrink-0";

export function Screen3Timeline() {
  const { cart } = useSimState();
  const { t } = useSimLang();
  const s = t.calculator.timeline;
  const [hovered, setHovered] = useState<BarId | null>(null);

  const result = computePrice(cart, SIM_CONFIG);
  const { perWeek, everyNWeeks } = lessonsPerWeek(result.actualHours, SIM_CONFIG);
  const pointLabel: Record<string, string> = {
    start: s.start,
    month1: s.month1,
    month2: s.month2,
    theoryExam: s.theoryExam,
    practiceExam: s.practiceExam,
    license: s.license,
  };

  return (
    <div className={`flex h-full flex-col ${layout.page}`}>
      <motion.h1 initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className={text.h1}>
        {s.title}
      </motion.h1>

      <div className="mt-10 flex min-h-0 flex-1 flex-col rounded-[28px] border border-black/[0.08] bg-white px-12 py-10">
        {/* Points */}
        <div className="flex">
          <div className={LABEL_COL} />
          <div className="relative mx-10 h-[104px] flex-1">
            {POINTS.map((p, i) => {
              const Icon = p.icon;
              return (
                <div
                  key={p.id}
                  className="absolute top-0 flex -translate-x-1/2 flex-col items-center gap-2"
                  style={{ left: `${pos(i)}%` }}
                >
                  <motion.span
                    layoutId={p.morph ? `journey-point-${p.id}` : undefined}
                    className="flex h-14 w-14 items-center justify-center rounded-full border-2 border-[#1C8A42]/70 bg-[#4FCB73]/12 text-[#1C8A42]"
                  >
                    <Icon size={24} />
                  </motion.span>
                  <span className="whitespace-nowrap text-[18px] font-semibold text-[#10231A]">{pointLabel[p.id]}</span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Axis: baseline, a tick per point, and "≈ 1 month" brackets on the month-long segments */}
        <div className="flex">
          <div className={LABEL_COL} />
          <div className="relative mx-10 h-12 flex-1">
            <div className="absolute left-0 right-0 top-2 h-[2px] bg-black/15" />
            {POINTS.map((p, i) => (
              <div
                key={p.id}
                className="absolute top-0 h-[18px] w-[2px] -translate-x-1/2 bg-black/30"
                style={{ left: `${pos(i)}%` }}
              />
            ))}
            {APPROX_MONTH_SEGMENTS.map(([a, b]) => (
              <div
                key={`${a}-${b}`}
                className="absolute top-5 flex flex-col items-center"
                style={{ left: `calc(${pos(a)}% + 10px)`, width: `calc(${pos(b) - pos(a)}% - 20px)` }}
              >
                <div className="h-2 w-full rounded-b-md border-x-2 border-b-2 border-[#A9700F]/60" />
                <span className="mt-1 whitespace-nowrap rounded-full bg-[#F0B429]/15 px-3 py-0.5 text-[15px] font-semibold text-[#A9700F]">
                  {s.approxMonth}
                </span>
              </div>
            ))}
          </div>
        </div>

        {/* Bars */}
        <div className="mt-8 flex flex-1 flex-col justify-around">
          {BARS.map((bar) => {
            const active = hovered === bar.id;
            const Icon = bar.icon;
            return (
              <div
                key={bar.id}
                className="flex items-center"
                onMouseEnter={() => setHovered(bar.id)}
                onMouseLeave={() => setHovered(null)}
              >
                <div
                  className={`${LABEL_COL} flex items-center gap-3 text-[20px] font-semibold transition-colors ${
                    active ? "text-[#1C8A42]" : "text-[#10231A]"
                  }`}
                >
                  <span
                    className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl transition-colors ${
                      active ? "bg-[#1C8A42] text-white" : "bg-[#4FCB73]/15 text-[#1C8A42]"
                    }`}
                  >
                    <Icon size={20} />
                  </span>
                  <span className="leading-tight">{s.bars[bar.id]}</span>
                </div>

                <div className="relative mx-10 h-10 flex-1">
                  {/* faint guide lines at every point so each bar's start/end can be read against the axis */}
                  {POINTS.map((p, i) => (
                    <div
                      key={p.id}
                      className="absolute top-0 h-full w-px -translate-x-1/2 bg-black/[0.06]"
                      style={{ left: `${pos(i)}%` }}
                    />
                  ))}
                  <motion.div
                    initial={{ scaleX: 0 }}
                    animate={{ scaleX: 1 }}
                    transition={{ duration: 0.6, ease: "easeOut", delay: 0.15 }}
                    className={`absolute top-1/2 h-5 origin-left -translate-y-1/2 rounded-md transition-[background-color,box-shadow] duration-200 ${
                      active ? "bg-[#1C8A42] shadow-[0_0_18px_2px_rgba(28,138,66,0.4)]" : "bg-[#4FCB73]/55"
                    }`}
                    style={{ left: `${pos(bar.from)}%`, width: `${pos(bar.to) - pos(bar.from)}%` }}
                  />
                  {[bar.from, bar.to].map((p) => (
                    <div
                      key={p}
                      className={`absolute top-1/2 h-9 w-[5px] -translate-x-1/2 -translate-y-1/2 rounded-full transition-colors duration-200 ${
                        active ? "bg-[#1C8A42]" : "bg-[#1C8A42]/70"
                      }`}
                      style={{ left: `${pos(p)}%` }}
                    />
                  ))}
                </div>
              </div>
            );
          })}
        </div>

        <p className="mt-6 text-center text-[18px] text-[#10231A]/60">
          {cart.hours > 0
            ? perWeek > 0
              ? s.perWeek(perWeek)
              : everyNWeeks
                ? s.everyNWeeks(everyNWeeks)
                : ""
            : s.noHours}
        </p>
      </div>
    </div>
  );
}
