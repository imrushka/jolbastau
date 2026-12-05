"use client";

import { motion } from "framer-motion";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useSimDispatch, useSimState } from "../../state/sim-context";
import { useSimLang } from "../../state/use-sim-lang";
import { SIM_CONFIG } from "@/lib/sim/config";
import { applyDiscount } from "@/lib/sim/pricing";
import { PriceTag } from "./PriceTag";
import type { PriceResult } from "@/lib/sim/types";

const CARD_WIDTH = 300;
const CARD_GAP = 320;

export function Roulette({ result }: { result: PriceResult }) {
  const { cart } = useSimState();
  const dispatch = useSimDispatch();
  const { t } = useSimLang();
  const s = t.calculator.cart;
  const currency = SIM_CONFIG.currency;
  const packages = SIM_CONFIG.theoryPackages;

  const slots = [...packages.map((p) => p.id), "custom"];
  // matchedPackageId alone is ambiguous (theory and practice packages share ids like "comfort"),
  // so confirm the match is actually a *theory* package before pointing the roulette at it —
  // otherwise a pure-practice "comfort" match would wrongly highlight the theory "Комфорт" card.
  const isTheoryMatch =
    result.matchedPackageId !== "custom" && result.componentIds[0] === `theoryPackage:${result.matchedPackageId}`;
  const activeIndex = isTheoryMatch ? packages.findIndex((p) => p.id === result.matchedPackageId) : slots.length - 1;
  const isCustomActive = activeIndex === slots.length - 1;

  const goTo = (delta: 1 | -1) => {
    const currentReal = packages.findIndex((p) => p.id === result.matchedPackageId);
    const base = currentReal === -1 ? 0 : currentReal;
    const next = (base + delta + packages.length) % packages.length;
    dispatch({ type: "APPLY_PACKAGE", packageId: packages[next].id });
  };

  return (
    <div className="relative">
      <div className="relative h-[300px] overflow-hidden">
        {slots.map((id, i) => {
          const offset = i - activeIndex;
          if (Math.abs(offset) > 1) return null;
          const isCustom = id === "custom";
          const pkg = isCustom ? null : packages.find((p) => p.id === id)!;
          const copy = isCustom ? null : t.calculator.packages.theory[id as keyof typeof t.calculator.packages.theory];
          const price = isCustom ? result.total : pkg!.price;
          const discounted = isCustom ? result.totalWithDiscount : applyDiscount(pkg!.price, SIM_CONFIG);
          const title = isCustom ? s.customTitle : copy!.title;
          const front = offset === 0;

          return (
            <motion.div
              key={id}
              initial={false}
              animate={{
                x: offset * CARD_GAP,
                scale: front ? 1 : 0.82,
                opacity: front ? 1 : 0.3,
                zIndex: front ? 2 : 1,
              }}
              transition={{ type: "spring", stiffness: 260, damping: 28 }}
              style={{ width: CARD_WIDTH }}
              className={`absolute left-1/2 top-0 -translate-x-1/2 rounded-[22px] border p-5 ${
                front ? "border-[#1C8A42]/60 bg-[#4FCB73]/[0.06] shadow-lg" : "border-black/10 bg-white"
              }`}
            >
              {!isCustom && pkg?.badge && front && (
                <span className="absolute -top-2.5 right-4 rounded-full bg-[#4FCB73] px-2 py-0.5 text-[11px] font-bold text-[#0B3D1F]">
                  {t.calculator.packages.best}
                </span>
              )}

              {isCustom ? (
                front ? (
                  <CustomChecklist result={result} />
                ) : (
                  <p className="text-[15px] font-semibold text-[#10231A]/70">{title}</p>
                )
              ) : (
                <>
                  <p className="text-[16px] font-semibold text-[#10231A]">{title}</p>
                  {front && <p className="mt-2 text-[13px] leading-snug text-[#10231A]/55">{copy!.desc}</p>}
                  <div className="mt-3">
                    <PriceTag price={price} discountedPrice={discounted} payToday={cart.payToday} currency={currency} size="md" />
                  </div>
                  <p className="mt-1 text-[13px] text-[#10231A]/45">{pkg!.hours} ч.</p>
                </>
              )}
            </motion.div>
          );
        })}
      </div>

      <button
        type="button"
        onClick={() => goTo(-1)}
        aria-label="prev"
        className="sim-glow absolute left-0 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full border border-black/15 bg-white text-[#10231A]/70"
      >
        <ChevronLeft size={18} />
      </button>
      <button
        type="button"
        onClick={() => goTo(1)}
        aria-label="next"
        className="sim-glow absolute right-0 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full border border-black/15 bg-white text-[#10231A]/70"
      >
        <ChevronRight size={18} />
      </button>

      <div className="mt-2 flex justify-center gap-1.5">
        {slots.map((id, i) => (
          <span
            key={id}
            className={`h-1.5 w-1.5 rounded-full ${i === activeIndex ? "bg-[#4FCB73]" : "bg-black/15"}`}
          />
        ))}
      </div>

      {isCustomActive ? (
        <p className="mt-2 text-center text-[13px] text-[#10231A]/45">{s.customComposition}</p>
      ) : null}
    </div>
  );
}

/** The only place the interactive cart-builder (checkboxes + hours) appears — the custom card. */
function CustomChecklist({ result }: { result: PriceResult }) {
  const { cart } = useSimState();
  const dispatch = useSimDispatch();
  const { t } = useSimLang();
  const s = t.calculator.cart;
  const currency = SIM_CONFIG.currency;

  return (
    <div className="flex flex-col gap-2">
      <p className="text-[16px] font-semibold text-[#10231A]">{s.customTitle}</p>

      <Check
        checked={cart.theory}
        onChange={(v) => dispatch({ type: "UPDATE_CART", patch: { theory: v } })}
        label={s.theory}
      />
      <Check
        checked={cart.med073}
        onChange={(v) => dispatch({ type: "UPDATE_CART", patch: { med073: v } })}
        label={s.med073}
      />
      <Check checked={cart.pdd} onChange={(v) => dispatch({ type: "UPDATE_CART", patch: { pdd: v } })} label={s.pdd} />

      <div className="mt-1 flex items-center justify-between rounded-lg border border-black/[0.06] bg-[#F6F8F7] px-3 py-2">
        <span className="text-[14px] text-[#10231A]/80">{s.hours}</span>
        <div className="flex items-center gap-2">
          <Stepper onClick={() => dispatch({ type: "UPDATE_CART", patch: { hours: Math.max(0, cart.hours - 1) } })}>
            −
          </Stepper>
          <span className="w-7 text-center text-[16px] font-bold text-[#10231A]">{cart.hours}</span>
          <Stepper onClick={() => dispatch({ type: "UPDATE_CART", patch: { hours: cart.hours + 1 } })}>+</Stepper>
        </div>
      </div>

      <div className="mt-1">
        <PriceTag
          price={result.total}
          discountedPrice={result.totalWithDiscount}
          payToday={cart.payToday}
          currency={currency}
          size="md"
        />
      </div>
    </div>
  );
}

function Check({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <label className="flex items-center gap-2.5 rounded-lg border border-black/[0.06] bg-[#F6F8F7] px-3 py-2 text-[14px] text-[#10231A]/85">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="h-4 w-4 accent-[#1C8A42]"
      />
      {label}
    </label>
  );
}

function Stepper({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex h-7 w-7 items-center justify-center rounded-full bg-black/5 text-[16px] text-[#10231A] hover:bg-black/10"
    >
      {children}
    </button>
  );
}
