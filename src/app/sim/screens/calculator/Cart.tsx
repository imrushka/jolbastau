"use client";

import { motion } from "framer-motion";
import { useSimDispatch, useSimState } from "../../state/sim-context";
import { useSimLang } from "../../state/use-sim-lang";
import { SIM_CONFIG } from "@/lib/sim/config";
import type { CartMode, PriceResult } from "@/lib/sim/types";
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
  if (result.matchedPackageId !== "custom") {
    const item = result.lineItems.find((li) => li.id.endsWith(`:${result.matchedPackageId}`));
    if (item) return packageTitle(result.matchedPackageId, item.labelKey as "theoryPackage" | "practicePackage", t);
  }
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
  const theoryOnlyUpsell = cart.mode === "withTheory" && cart.theory && cart.hours === 0;
  const betterPackage = result.matchedPackageId !== "custom" && result.actualHours > cart.hours;

  const startTheory = SIM_CONFIG.theoryPackages.find((p) => p.id === "start")!;
  const bumpItem = result.lineItems.find(
    (li) => li.labelKey === "theoryPackage" || li.labelKey === "practicePackage",
  );

  const setMode = (mode: CartMode) =>
    dispatch({ type: "UPDATE_CART", patch: { mode, theory: mode === "withTheory" } });

  const maxBar = Math.max(result.separateSum, result.total, 1);

  return (
    <div className="sim-scrollbar flex h-full flex-col gap-4 overflow-y-auto pr-1">
      <div className="flex items-center justify-between">
        <h2 className={text.label}>{s.title}</h2>
        <div className="flex overflow-hidden rounded-full border border-white/15 text-[13px]">
          <button
            type="button"
            onClick={() => setMode("withTheory")}
            className={`px-3 py-1.5 transition-colors ${cart.mode === "withTheory" ? "bg-[#7ED957] text-[#0B3D1F]" : "text-white/60"}`}
          >
            {t.calculator.packages.withTheory}
          </button>
          <button
            type="button"
            onClick={() => setMode("practiceOnly")}
            className={`px-3 py-1.5 transition-colors ${cart.mode === "practiceOnly" ? "bg-[#7ED957] text-[#0B3D1F]" : "text-white/60"}`}
          >
            {t.calculator.packages.practiceOnly}
          </button>
        </div>
      </div>

      <label className="sim-glow flex items-center gap-3 rounded-xl border border-white/[0.06] bg-white/[0.02] px-4 py-3 text-[16px]">
        <input
          type="checkbox"
          checked={cart.theory}
          onChange={(e) =>
            dispatch({ type: "UPDATE_CART", patch: { theory: e.target.checked, mode: e.target.checked ? "withTheory" : "practiceOnly" } })
          }
          className="h-5 w-5 accent-[#7ED957]"
        />
        {s.theory}
      </label>
      <label className="sim-glow flex items-center gap-3 rounded-xl border border-white/[0.06] bg-white/[0.02] px-4 py-3 text-[16px]">
        <input
          type="checkbox"
          checked={cart.med073}
          onChange={(e) => dispatch({ type: "UPDATE_CART", patch: { med073: e.target.checked } })}
          className="h-5 w-5 accent-[#7ED957]"
        />
        {s.med073}
      </label>
      <label className="sim-glow flex items-center gap-3 rounded-xl border border-white/[0.06] bg-white/[0.02] px-4 py-3 text-[16px]">
        <input
          type="checkbox"
          checked={cart.pdd}
          onChange={(e) => dispatch({ type: "UPDATE_CART", patch: { pdd: e.target.checked } })}
          className="h-5 w-5 accent-[#7ED957]"
        />
        {s.pdd}
      </label>

      <div className="flex items-center justify-between gap-2 rounded-xl border border-white/[0.06] bg-white/[0.02] px-4 py-3">
        <span className="text-[16px]">{s.hours}</span>
        <div className="flex items-center gap-3">
          <Stepper onClick={() => dispatch({ type: "UPDATE_CART", patch: { hours: Math.max(0, cart.hours - 1) } })}>
            −
          </Stepper>
          <span className="w-9 text-center text-[20px] font-bold">{cart.hours}</span>
          <Stepper onClick={() => dispatch({ type: "UPDATE_CART", patch: { hours: cart.hours + 1 } })}>+</Stepper>
          <div className="ml-2 flex overflow-hidden rounded-full border border-white/20 text-[13px]">
            <button
              type="button"
              onClick={() => dispatch({ type: "UPDATE_CART", patch: { transmission: "auto" } })}
              className={`px-3 py-1.5 ${cart.transmission === "auto" ? "bg-[#7ED957] text-[#0B3D1F]" : "text-white/60"}`}
            >
              {s.transmissionAuto}
            </button>
            <button
              type="button"
              onClick={() => dispatch({ type: "UPDATE_CART", patch: { transmission: "manual" } })}
              className={`px-3 py-1.5 ${cart.transmission === "manual" ? "bg-[#7ED957] text-[#0B3D1F]" : "text-white/60"}`}
            >
              {s.transmissionManual}
            </button>
          </div>
        </div>
      </div>

      <p className="text-[14px] text-white/50">
        {s.composition}: <span className="text-white/90">{buildComposition(result, t)}</span>
      </p>

      {lowHours && (
        <Hint tone="warn">
          <p>{s.lowHoursWarning.replace("{n}", String(SIM_CONFIG.lowHoursWarning.ifNoExperienceBelow))}</p>
          <button
            type="button"
            onClick={() => dispatch({ type: "UPDATE_CART", patch: { hours: SIM_CONFIG.lowHoursWarning.recommend } })}
            className="mt-2 rounded-lg border border-[#ffd79a]/50 px-3 py-1.5 text-[14px] hover:bg-white/10"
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
            className="mt-2 rounded-lg border border-white/30 px-3 py-1.5 text-[14px] hover:bg-white/10"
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
            .replace("{reqPrice}", (cart.hours * SIM_CONFIG.separate.hour[cart.transmission]).toLocaleString("ru-RU"))}
        </Hint>
      )}

      {result.savings > 0 && (
        <div className="rounded-xl border border-[#E8B84B]/25 bg-[#E8B84B]/[0.08] p-4">
          <div className="flex items-center justify-between text-[13px] text-white/55">
            <span>{s.separateLabel}</span>
            <span className="text-white/40 line-through">
              {result.separateSum.toLocaleString("ru-RU")} {currency}
            </span>
          </div>
          <motion.div
            key={`separate-${result.separateSum}`}
            className="mt-1 h-2 rounded-full bg-white/20"
            initial={{ width: 0 }}
            animate={{ width: `${(result.separateSum / maxBar) * 100}%` }}
            transition={{ duration: 0.5, ease: "easeOut" }}
          />

          <div className="mt-3 flex items-center justify-between text-[13px] text-white/55">
            <span>{s.comboLabel}</span>
            <span className="font-semibold text-[#E8B84B]">
              {result.total.toLocaleString("ru-RU")} {currency}
            </span>
          </div>
          <motion.div
            key={`combo-${result.total}`}
            className="mt-1 h-2.5 rounded-full bg-[#E8B84B] shadow-[0_0_14px_1px_rgba(232,184,75,0.5)]"
            initial={{ width: 0 }}
            animate={{ width: `${(result.total / maxBar) * 100}%` }}
            transition={{ duration: 0.6, ease: "easeOut", delay: 0.1 }}
          />

          <motion.p
            key={`amount-${result.savings}`}
            initial={{ opacity: 0, scale: 0.9 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ delay: 0.3, type: "spring", stiffness: 300 }}
            className="mt-3 text-center text-[15px] font-semibold text-[#E8B84B]"
          >
            {s.savings.replace("{amount}", result.savings.toLocaleString("ru-RU"))}
          </motion.p>
        </div>
      )}

      <div className="mt-auto flex flex-col gap-4 border-t border-white/10 pt-4">
        <div className="flex items-center justify-between rounded-xl border border-white/[0.06] bg-white/[0.02] px-4 py-3">
          <span className="text-[15px]">{cart.payToday ? s.payToday : s.payLater}</span>
          <button
            type="button"
            role="switch"
            aria-checked={cart.payToday}
            onClick={() => dispatch({ type: "UPDATE_CART", patch: { payToday: !cart.payToday } })}
            className={`relative h-7 w-13 rounded-full transition-colors ${cart.payToday ? "bg-[#E8B84B]" : "bg-white/20"}`}
            style={{ width: 52 }}
          >
            <motion.span
              className="absolute top-1 h-5 w-5 rounded-full bg-white"
              animate={{ x: cart.payToday ? 26 : 4 }}
              transition={{ type: "spring", stiffness: 400, damping: 30 }}
            />
          </button>
        </div>

        <Roulette result={result} />

        <div className="flex flex-wrap items-center justify-between gap-2 text-[13px] text-white/45">
          <span>
            {tt.timeToLicense}: {tt.fromScratch.replace("{n}", String(SIM_CONFIG.timeline.fromScratchMonths))}
          </span>
          <span>
            {tt.kaspi.replace("{amount}", result.kaspiMonthly.toLocaleString("ru-RU"))} ({tt.kaspiNote})
          </span>
        </div>
        <p className="text-center text-[13px] leading-relaxed text-white/35">{tt.allIncluded}</p>
      </div>
    </div>
  );
}

function Stepper({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex h-8 w-8 items-center justify-center rounded-full bg-white/10 text-[18px] hover:bg-white/20"
    >
      {children}
    </button>
  );
}

function Hint({ tone, children }: { tone: "warn" | "neutral" | "good"; children: React.ReactNode }) {
  const palette =
    tone === "warn"
      ? "bg-[#E8B84B]/10 text-[#ffd79a] border-[#E8B84B]/20"
      : tone === "good"
        ? "bg-[#7ED957]/10 text-[#c8f5ab] border-[#7ED957]/20"
        : "bg-white/[0.03] text-white/80 border-white/10";
  return <div className={`rounded-xl border px-4 py-3 text-[14px] ${palette}`}>{children}</div>;
}
