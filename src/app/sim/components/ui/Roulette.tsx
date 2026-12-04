"use client";

import { motion } from "framer-motion";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useSimDispatch, useSimState } from "../../state/sim-context";
import { useSimLang } from "../../state/use-sim-lang";
import { SIM_CONFIG } from "@/lib/sim/config";
import { applyDiscount } from "@/lib/sim/pricing";
import { PriceTag } from "./PriceTag";
import type { PriceResult } from "@/lib/sim/types";

export function Roulette({ result }: { result: PriceResult }) {
  const { cart } = useSimState();
  const dispatch = useSimDispatch();
  const { t } = useSimLang();
  const currency = SIM_CONFIG.currency;

  const packages = cart.mode === "withTheory" ? SIM_CONFIG.theoryPackages : SIM_CONFIG.practicePackages;
  const titles = cart.mode === "withTheory" ? t.calculator.packages.theory : t.calculator.packages.practice;

  const slots = [...packages.map((p) => p.id), "custom"];
  const activeIndex = result.matchedPackageId === "custom" ? slots.length - 1 : slots.indexOf(result.matchedPackageId);

  const goTo = (delta: 1 | -1) => {
    const realCount = packages.length;
    const currentReal = packages.findIndex((p) => p.id === result.matchedPackageId);
    const base = currentReal === -1 ? 0 : currentReal;
    const next = (base + delta + realCount) % realCount;
    dispatch({ type: "APPLY_PACKAGE", mode: cart.mode, packageId: packages[next].id });
  };

  return (
    <div className="relative">
      <div className="relative h-[180px] overflow-hidden">
        {slots.map((id, i) => {
          const offset = i - activeIndex;
          if (Math.abs(offset) > 1) return null;
          const isCustom = id === "custom";
          const pkg = isCustom ? null : packages.find((p) => p.id === id)!;
          const price = isCustom ? result.total : pkg!.price;
          const discounted = isCustom ? result.totalWithDiscount : applyDiscount(pkg!.price, SIM_CONFIG);
          const title = isCustom ? t.calculator.packages.custom : titles[id as keyof typeof titles].title;

          return (
            <motion.div
              key={id}
              initial={false}
              animate={{
                x: offset * 230,
                scale: offset === 0 ? 1 : 0.84,
                opacity: offset === 0 ? 1 : 0.35,
                zIndex: offset === 0 ? 2 : 1,
              }}
              transition={{ type: "spring", stiffness: 260, damping: 28 }}
              className={`absolute left-1/2 top-0 w-[260px] -translate-x-1/2 rounded-[22px] border p-5 ${
                offset === 0
                  ? "border-[#7ED957]/70 bg-[#7ED957]/[0.08]"
                  : "border-white/10 bg-white/[0.02]"
              }`}
            >
              {!isCustom && pkg?.badge && offset === 0 && (
                <span className="absolute -top-2.5 right-4 rounded-full bg-[#7ED957] px-2 py-0.5 text-[11px] font-bold text-[#0B3D1F]">
                  {t.calculator.packages.best}
                </span>
              )}
              <p className="text-[15px] font-semibold text-white/80">{title}</p>
              <div className="mt-2">
                <PriceTag price={price} discountedPrice={discounted} payToday={cart.payToday} currency={currency} size="md" />
              </div>
              {!isCustom && (
                <p className="mt-1 text-[13px] text-white/40">{pkg!.hours} ч.</p>
              )}
            </motion.div>
          );
        })}
      </div>

      <button
        type="button"
        onClick={() => goTo(-1)}
        aria-label="prev"
        className="sim-glow absolute left-0 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full border border-white/15 bg-white/[0.04] text-white/70"
      >
        <ChevronLeft size={18} />
      </button>
      <button
        type="button"
        onClick={() => goTo(1)}
        aria-label="next"
        className="sim-glow absolute right-0 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full border border-white/15 bg-white/[0.04] text-white/70"
      >
        <ChevronRight size={18} />
      </button>

      <div className="mt-2 flex justify-center gap-1.5">
        {slots.map((id, i) => (
          <span
            key={id}
            className={`h-1.5 w-1.5 rounded-full ${i === activeIndex ? "bg-[#7ED957]" : "bg-white/20"}`}
          />
        ))}
      </div>
    </div>
  );
}
