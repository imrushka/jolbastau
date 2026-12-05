"use client";

import { motion } from "framer-motion";
import { useSimDispatch, useSimState } from "../../state/sim-context";
import { useSimLang } from "../../state/use-sim-lang";
import { SIM_CONFIG } from "@/lib/sim/config";
import type { PriceResult } from "@/lib/sim/types";
import { Roulette } from "../../components/ui/Roulette";
import { text } from "../../styles";

function packageTitle(
  id: string,
  mode: "theoryPackage" | "practicePackage",
  t: ReturnType<typeof useSimLang>["t"],
): string {
  const group = mode === "theoryPackage" ? t.calculator.packages.theory : t.calculator.packages.practice;
  return group[id as keyof typeof group]?.title ?? id;
}

function buildComposition(result: PriceResult, t: ReturnType<typeof useSimLang>["t"]): string {
  if (result.lineItems.length === 0) return t.calculator.cart.customComposition;
  return result.lineItems
    .map((li) => {
      if (li.labelKey === "theoryPackage" || li.labelKey === "practicePackage") {
        return packageTitle(li.id.split(":")[1], li.labelKey, t);
      }
      return t.calculator.lineItems[li.labelKey as keyof typeof t.calculator.lineItems];
    })
    .join(" + ");
}

export function Cart({ result }: { result: PriceResult }) {
  const { answers, cart } = useSimState();
  const dispatch = useSimDispatch();
  const { t } = useSimLang();
  const s = t.calculator.cart;
  const tt = t.calculator.totals;
  const currency = SIM_CONFIG.currency;

  const lowHours =
    answers.experience === "none" && cart.hours > 0 && cart.hours < SIM_CONFIG.lowHoursWarning.ifNoExperienceBelow;
  const theoryOnlyUpsell = cart.theory && cart.hours === 0;
  const betterPackage = result.matchedPackageId !== "custom" && result.actualHours > cart.hours;

  const startTheory = SIM_CONFIG.theoryPackages.find((p) => p.id === "start")!;
  const bumpItem = result.lineItems.find(
    (li) => li.labelKey === "theoryPackage" || li.labelKey === "practicePackage",
  );

  const maxBar = Math.max(result.separateSum, result.total, 1);

  return (
    <div className="sim-scrollbar flex h-full flex-col gap-4 overflow-y-auto pr-1">
      <h2 className={text.label}>{s.title}</h2>

      <div className="flex items-center justify-between rounded-xl border border-black/[0.06] bg-[#F6F8F7] px-4 py-3">
        <span className="text-[15px] text-[#10231A]/85">{cart.payToday ? s.payToday : s.payLater}</span>
        <button
          type="button"
          role="switch"
          aria-checked={cart.payToday}
          onClick={() => dispatch({ type: "UPDATE_CART", patch: { payToday: !cart.payToday } })}
          className={`relative h-7 rounded-full transition-colors ${cart.payToday ? "bg-[#F0B429]" : "bg-black/15"}`}
          style={{ width: 52 }}
        >
          <motion.span
            className="absolute top-1 h-5 w-5 rounded-full bg-white shadow"
            animate={{ x: cart.payToday ? 26 : 4 }}
            transition={{ type: "spring", stiffness: 400, damping: 30 }}
          />
        </button>
      </div>

      <Roulette result={result} />

      <p className="text-center text-[14px] text-[#10231A]/50">
        {s.composition}: <span className="text-[#10231A]/90">{buildComposition(result, t)}</span>
      </p>

      {lowHours && (
        <Hint tone="warn">
          <p>{s.lowHoursWarning.replace("{n}", String(SIM_CONFIG.lowHoursWarning.ifNoExperienceBelow))}</p>
          <button
            type="button"
            onClick={() => dispatch({ type: "UPDATE_CART", patch: { hours: SIM_CONFIG.lowHoursWarning.recommend } })}
            className="mt-2 rounded-lg border border-[#A9700F]/40 px-3 py-1.5 text-[14px] hover:bg-black/5"
          >
            {s.pickHours.replace("{n}", String(SIM_CONFIG.lowHoursWarning.recommend))}
          </button>
        </Hint>
      )}

      {theoryOnlyUpsell && (
        <Hint tone="neutral">
          <p>
            {s.theoryOnlyHint
              .replace("{price}", (startTheory.price - SIM_CONFIG.separate.theory).toLocaleString("ru-RU"))
              .replace("{hours}", String(startTheory.hours))}
          </p>
          <button
            type="button"
            onClick={() => dispatch({ type: "UPDATE_CART", patch: { hours: startTheory.hours } })}
            className="mt-2 rounded-lg border border-black/15 px-3 py-1.5 text-[14px] hover:bg-black/5"
          >
            {s.add}
          </button>
        </Hint>
      )}

      {betterPackage && bumpItem && (
        <Hint tone="good">
          {s.betterPackage
            .replace("{name}", packageTitle(bumpItem.id.split(":")[1], bumpItem.labelKey as "theoryPackage" | "practicePackage", t))
            .replace("{hours}", String(result.actualHours))
            .replace("{price}", bumpItem.price.toLocaleString("ru-RU"))
            .replace("{reqHours}", String(cart.hours))
            .replace("{reqPrice}", (cart.hours * SIM_CONFIG.separate.hour).toLocaleString("ru-RU"))}
        </Hint>
      )}

      {result.savings > 0 && (
        <div className="rounded-xl border border-[#F0B429]/30 bg-[#F0B429]/[0.07] p-4">
          <div className="flex items-center justify-between text-[13px] text-[#10231A]/55">
            <span>{s.separateLabel}</span>
            <span className="text-[#10231A]/40 line-through">
              {result.separateSum.toLocaleString("ru-RU")} {currency}
            </span>
          </div>
          <motion.div
            key={`separate-${result.separateSum}`}
            className="mt-1 h-2 rounded-full bg-black/10"
            initial={{ width: 0 }}
            animate={{ width: `${(result.separateSum / maxBar) * 100}%` }}
            transition={{ duration: 0.5, ease: "easeOut" }}
          />

          <div className="mt-3 flex items-center justify-between text-[13px] text-[#10231A]/55">
            <span>{s.comboLabel}</span>
            <span className="font-semibold text-[#A9700F]">
              {result.total.toLocaleString("ru-RU")} {currency}
            </span>
          </div>
          <motion.div
            key={`combo-${result.total}`}
            className="mt-1 h-2.5 rounded-full bg-[#F0B429] shadow-[0_0_14px_1px_rgba(240,180,41,0.4)]"
            initial={{ width: 0 }}
            animate={{ width: `${(result.total / maxBar) * 100}%` }}
            transition={{ duration: 0.6, ease: "easeOut", delay: 0.1 }}
          />

          <motion.p
            key={`amount-${result.savings}`}
            initial={{ opacity: 0, scale: 0.9 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ delay: 0.3, type: "spring", stiffness: 300 }}
            className="mt-3 text-center text-[15px] font-semibold text-[#A9700F]"
          >
            {s.savings.replace("{amount}", result.savings.toLocaleString("ru-RU"))}
          </motion.p>
        </div>
      )}

      <div className="mt-auto flex flex-col gap-3 border-t border-black/10 pt-4">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[13px] text-[#10231A]/50">
          <span>
            {tt.timeToLicense}: {tt.fromScratch.replace("{n}", String(SIM_CONFIG.timeline.fromScratchMonths))}
          </span>
        </div>
        <p className="text-center text-[13px] leading-relaxed text-[#10231A]/40">{tt.allIncluded}</p>
      </div>
    </div>
  );
}

function Hint({ tone, children }: { tone: "warn" | "neutral" | "good"; children: React.ReactNode }) {
  const palette =
    tone === "warn"
      ? "bg-[#F0B429]/10 text-[#8a5c0c] border-[#F0B429]/25"
      : tone === "good"
        ? "bg-[#4FCB73]/10 text-[#145c2d] border-[#4FCB73]/25"
        : "bg-black/[0.02] text-[#10231A]/80 border-black/10";
  return <div className={`rounded-xl border px-4 py-3 text-[14px] ${palette}`}>{children}</div>;
}
