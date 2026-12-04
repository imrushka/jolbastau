"use client";

import { useSimDispatch, useSimState } from "../../state/sim-context";
import { useSimLang } from "../../state/use-sim-lang";
import { SIM_CONFIG } from "@/lib/sim/config";
import type { PriceResult } from "@/lib/sim/types";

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
  const parts = result.lineItems.map((li) => {
    if (li.labelKey === "theoryPackage" || li.labelKey === "practicePackage") {
      const id = li.id.split(":")[1];
      return packageTitle(id, li.labelKey, t);
    }
    return t.calculator.lineItems[li.labelKey as keyof typeof t.calculator.lineItems];
  });
  return parts.join(" + ");
}

export function Cart({ result }: { result: PriceResult }) {
  const { answers, cart } = useSimState();
  const dispatch = useSimDispatch();
  const { t } = useSimLang();
  const s = t.calculator.cart;

  const lowHours =
    answers.experience === "none" && cart.hours > 0 && cart.hours < SIM_CONFIG.lowHoursWarning.ifNoExperienceBelow;
  const theoryOnlyUpsell = cart.mode === "withTheory" && cart.theory && cart.hours === 0;
  const betterPackage = result.matchedPackageId !== "custom" && result.actualHours > cart.hours;

  const startTheory = SIM_CONFIG.theoryPackages.find((p) => p.id === "start")!;
  const bumpItem = result.lineItems.find(
    (li) => li.labelKey === "theoryPackage" || li.labelKey === "practicePackage",
  );

  return (
    <div className="flex h-full flex-col gap-4">
      <h2 className="text-[20px] font-semibold text-white/80">{s.title}</h2>

      <label className="flex items-center justify-between gap-2 rounded-xl bg-white/5 px-4 py-3">
        <span className="flex items-center gap-3 text-[18px]">
          <input
            type="checkbox"
            checked={cart.theory}
            onChange={(e) => dispatch({ type: "UPDATE_CART", patch: { theory: e.target.checked, mode: e.target.checked ? "withTheory" : "practiceOnly" } })}
            className="h-5 w-5 accent-[#7ED957]"
          />
          {s.theory}
        </span>
      </label>
      <label className="flex items-center justify-between gap-2 rounded-xl bg-white/5 px-4 py-3">
        <span className="flex items-center gap-3 text-[18px]">
          <input
            type="checkbox"
            checked={cart.med073}
            onChange={(e) => dispatch({ type: "UPDATE_CART", patch: { med073: e.target.checked } })}
            className="h-5 w-5 accent-[#7ED957]"
          />
          {s.med073}
        </span>
      </label>
      <label className="flex items-center justify-between gap-2 rounded-xl bg-white/5 px-4 py-3">
        <span className="flex items-center gap-3 text-[18px]">
          <input
            type="checkbox"
            checked={cart.pdd}
            onChange={(e) => dispatch({ type: "UPDATE_CART", patch: { pdd: e.target.checked } })}
            className="h-5 w-5 accent-[#7ED957]"
          />
          {s.pdd}
        </span>
      </label>

      <div className="flex items-center justify-between gap-2 rounded-xl bg-white/5 px-4 py-3">
        <span className="text-[18px]">{s.hours}</span>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => dispatch({ type: "UPDATE_CART", patch: { hours: Math.max(0, cart.hours - 1) } })}
            className="flex h-9 w-9 items-center justify-center rounded-full bg-white/10 text-[20px] hover:bg-white/20"
          >
            −
          </button>
          <span className="w-10 text-center text-[22px] font-bold">{cart.hours}</span>
          <button
            type="button"
            onClick={() => dispatch({ type: "UPDATE_CART", patch: { hours: cart.hours + 1 } })}
            className="flex h-9 w-9 items-center justify-center rounded-full bg-white/10 text-[20px] hover:bg-white/20"
          >
            +
          </button>
          <div className="ml-2 flex overflow-hidden rounded-full border border-white/20 text-[14px]">
            <button
              type="button"
              onClick={() => dispatch({ type: "UPDATE_CART", patch: { transmission: "auto" } })}
              className={`px-3 py-1.5 ${cart.transmission === "auto" ? "bg-[#7ED957] text-[#0B3D1F]" : "text-white/70"}`}
            >
              {s.transmissionAuto}
            </button>
            <button
              type="button"
              onClick={() => dispatch({ type: "UPDATE_CART", patch: { transmission: "manual" } })}
              className={`px-3 py-1.5 ${cart.transmission === "manual" ? "bg-[#7ED957] text-[#0B3D1F]" : "text-white/70"}`}
            >
              {s.transmissionManual}
            </button>
          </div>
        </div>
      </div>

      <p className="text-[16px] text-white/60">
        {s.composition}: <span className="text-white">{buildComposition(result, t)}</span>
      </p>

      {lowHours && (
        <div className="rounded-xl bg-[#e2a33a]/20 px-4 py-3 text-[15px] text-[#ffd79a]">
          <p>{s.lowHoursWarning.replace("{n}", String(SIM_CONFIG.lowHoursWarning.ifNoExperienceBelow))}</p>
          <button
            type="button"
            onClick={() => dispatch({ type: "UPDATE_CART", patch: { hours: SIM_CONFIG.lowHoursWarning.recommend } })}
            className="mt-2 rounded-lg border border-[#ffd79a]/50 px-3 py-1.5 hover:bg-white/10"
          >
            {s.pickHours.replace("{n}", String(SIM_CONFIG.lowHoursWarning.recommend))}
          </button>
        </div>
      )}

      {theoryOnlyUpsell && (
        <div className="rounded-xl bg-white/5 px-4 py-3 text-[15px] text-white/80">
          <p>
            {s.theoryOnlyHint
              .replace("{price}", (startTheory.price - SIM_CONFIG.separate.theory).toLocaleString("ru-RU"))
              .replace("{hours}", String(startTheory.hours))}
          </p>
          <button
            type="button"
            onClick={() => dispatch({ type: "UPDATE_CART", patch: { hours: startTheory.hours } })}
            className="mt-2 rounded-lg border border-white/30 px-3 py-1.5 hover:bg-white/10"
          >
            {s.add}
          </button>
        </div>
      )}

      {betterPackage && bumpItem && (
        <div className="rounded-xl bg-[#7ED957]/10 px-4 py-3 text-[15px] text-[#c8f5ab]">
          {s.betterPackage
            .replace("{name}", packageTitle(bumpItem.id.split(":")[1], bumpItem.labelKey as "theoryPackage" | "practicePackage", t))
            .replace("{hours}", String(result.actualHours))
            .replace("{price}", bumpItem.price.toLocaleString("ru-RU"))
            .replace("{reqHours}", String(cart.hours))
            .replace("{reqPrice}", (cart.hours * SIM_CONFIG.separate.hour[cart.transmission]).toLocaleString("ru-RU"))}
        </div>
      )}

      {result.savings > 0 && (
        <div className="rounded-xl bg-[#7ED957]/10 px-4 py-3 text-[15px] text-[#c8f5ab]">
          {s.savings.replace("{amount}", result.savings.toLocaleString("ru-RU"))}
        </div>
      )}

      <div className="mt-auto flex items-center justify-between rounded-xl bg-white/5 px-4 py-3">
        <span className="text-[16px]">{cart.payToday ? s.payToday : s.payLater}</span>
        <button
          type="button"
          role="switch"
          aria-checked={cart.payToday}
          onClick={() => dispatch({ type: "UPDATE_CART", patch: { payToday: !cart.payToday } })}
          className={`relative h-8 w-14 rounded-full transition-colors ${cart.payToday ? "bg-[#7ED957]" : "bg-white/20"}`}
        >
          <span
            className={`absolute top-1 h-6 w-6 rounded-full bg-white transition-transform ${
              cart.payToday ? "translate-x-7" : "translate-x-1"
            }`}
          />
        </button>
      </div>
    </div>
  );
}
