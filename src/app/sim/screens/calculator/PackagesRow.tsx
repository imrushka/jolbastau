"use client";

import { useSimDispatch, useSimState } from "../../state/sim-context";
import { useSimLang } from "../../state/use-sim-lang";
import { SIM_CONFIG } from "@/lib/sim/config";
import type { CartMode, PriceResult } from "@/lib/sim/types";

export function PackagesRow({ result }: { result: PriceResult }) {
  const { cart } = useSimState();
  const dispatch = useSimDispatch();
  const { t } = useSimLang();
  const s = t.calculator.packages;
  const currency = SIM_CONFIG.currency;

  const setMode = (mode: CartMode) =>
    dispatch({ type: "UPDATE_CART", patch: { mode, theory: mode === "withTheory" } });

  const packages = cart.mode === "withTheory" ? SIM_CONFIG.theoryPackages : SIM_CONFIG.practicePackages;
  const titles = cart.mode === "withTheory" ? s.theory : s.practice;

  return (
    <div className="rounded-2xl bg-white/5 p-5">
      <div className="mb-3 flex overflow-hidden rounded-full border border-white/20 text-[15px] w-fit">
        <button
          type="button"
          onClick={() => setMode("withTheory")}
          className={`px-4 py-1.5 ${cart.mode === "withTheory" ? "bg-[#7ED957] text-[#0B3D1F]" : "text-white/70"}`}
        >
          {s.withTheory}
        </button>
        <button
          type="button"
          onClick={() => setMode("practiceOnly")}
          className={`px-4 py-1.5 ${cart.mode === "practiceOnly" ? "bg-[#7ED957] text-[#0B3D1F]" : "text-white/70"}`}
        >
          {s.practiceOnly}
        </button>
      </div>

      <div className="grid grid-cols-4 gap-4">
        {packages.map((pkg) => {
          const title = titles[pkg.id as keyof typeof titles];
          const active = result.matchedPackageId === pkg.id;
          return (
            <button
              key={pkg.id}
              type="button"
              onClick={() => dispatch({ type: "APPLY_PACKAGE", mode: cart.mode, packageId: pkg.id })}
              className={`relative flex flex-col rounded-xl border-2 p-4 text-left ${
                active ? "border-[#7ED957] bg-[#7ED957]/10" : "border-white/15 bg-white/5 hover:bg-white/10"
              }`}
            >
              {pkg.badge && (
                <span className="absolute -top-2.5 right-3 rounded-full bg-[#7ED957] px-2 py-0.5 text-[12px] font-bold text-[#0B3D1F]">
                  {s.best}
                </span>
              )}
              <span className="text-[18px] font-bold">{title.title}</span>
              <span className="mt-1 text-[22px] font-bold text-[#7ED957]">
                {pkg.price.toLocaleString("ru-RU")} {currency}
              </span>
              <span className="mt-2 text-[14px] leading-snug text-white/70">{title.desc}</span>
            </button>
          );
        })}

        <div
          className={`flex flex-col rounded-xl border-2 p-4 text-left ${
            result.matchedPackageId === "custom" ? "border-[#7ED957] bg-[#7ED957]/10" : "border-white/10 bg-white/5 opacity-50"
          }`}
        >
          <span className="text-[18px] font-bold">{s.custom}</span>
          {result.matchedPackageId === "custom" && (
            <span className="mt-1 text-[22px] font-bold text-[#7ED957]">
              {result.total.toLocaleString("ru-RU")} {currency}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
