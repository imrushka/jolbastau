"use client";

import { AnimatePresence, motion } from "framer-motion";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useSimDispatch, useSimState } from "../../state/sim-context";
import { useSimLang } from "../../state/use-sim-lang";
import { SIM_CONFIG } from "@/lib/sim/config";
import { applyDiscount, computePrice, monthlyPayment } from "@/lib/sim/pricing";
import { CUSTOM_SLOT } from "@/lib/sim/reducer";
import { PriceTag } from "./PriceTag";
import type { CartContents } from "@/lib/sim/types";

const CARD_WIDTH = 400;
const CARD_GAP = 430;
const SLOTS = [...SIM_CONFIG.theoryPackages.map((p) => p.id), CUSTOM_SLOT];

/**
 * Position of card `i` relative to the selected card on a circular track: 0 = front,
 * 1 = right, -1 = left, 2 = parked behind the front card (only with 4+ cards).
 * Every card stays mounted so each move animates instead of popping in/out.
 */
function ringOffset(i: number, active: number): number {
  const n = SLOTS.length;
  const d = (((i - active) % n) + n) % n;
  return d > n / 2 ? d - n : d;
}

export function Roulette() {
  const { cart } = useSimState();
  const dispatch = useSimDispatch();
  const { t } = useSimLang();
  const currency = SIM_CONFIG.currency;

  const activeIndex = Math.max(0, SLOTS.indexOf(cart.slot));
  const select = (slot: string) => dispatch({ type: "SELECT_SLOT", slot });
  const step = (delta: 1 | -1) => select(SLOTS[(activeIndex + delta + SLOTS.length) % SLOTS.length]);

  const customContents: CartContents = cart.customDraft ?? {
    theory: cart.theory,
    med073: cart.med073,
    pdd: cart.pdd,
    hours: cart.hours,
  };
  const customResult = computePrice(customContents, SIM_CONFIG);

  return (
    <div className="flex w-full flex-col items-center">
      <div
        className="relative h-[520px] w-full overflow-hidden"
        style={{
          maskImage: "linear-gradient(to right, transparent, black 14%, black 86%, transparent)",
          WebkitMaskImage: "linear-gradient(to right, transparent, black 14%, black 86%, transparent)",
        }}
      >
        {SLOTS.map((id, i) => {
          const offset = ringOffset(i, activeIndex);
          const front = offset === 0;
          const parked = Math.abs(offset) > 1;
          const isCustom = id === CUSTOM_SLOT;
          const pkg = SIM_CONFIG.theoryPackages.find((p) => p.id === id);

          const price = isCustom ? customResult.total : pkg!.price;
          const discounted = isCustom ? customResult.totalWithDiscount : applyDiscount(pkg!.price, SIM_CONFIG);
          const monthly = monthlyPayment(cart.payToday ? discounted : price, SIM_CONFIG);
          const copy = isCustom ? null : t.calculator.packages.theory[id as keyof typeof t.calculator.packages.theory];

          return (
            <motion.div
              key={id}
              initial={false}
              animate={{
                x: parked ? 0 : offset * CARD_GAP,
                y: "-50%",
                scale: front ? 1 : parked ? 0.6 : 0.86,
                opacity: front ? 1 : parked ? 0 : 0.6,
              }}
              transition={{ type: "spring", stiffness: 210, damping: 26 }}
              style={{ width: CARD_WIDTH, marginLeft: -CARD_WIDTH / 2, zIndex: front ? 3 : parked ? 1 : 2 }}
              onClick={front ? undefined : () => select(id)}
              className={`absolute left-1/2 top-1/2 flex flex-col rounded-[28px] border bg-white p-7 ${
                front
                  ? "border-[#1C8A42]/60 shadow-[0_18px_40px_-18px_rgba(28,138,66,0.45)]"
                  : "cursor-pointer border-black/10"
              } ${parked ? "pointer-events-none" : ""}`}
            >
              {!isCustom && pkg?.badge && (
                <span className="absolute -top-3 right-5 rounded-full bg-[#4FCB73] px-3 py-1 text-[12px] font-bold text-[#0B3D1F]">
                  {t.calculator.packages.best}
                </span>
              )}

              <div className={front ? "" : "pointer-events-none"}>
                <p className="text-[28px] font-bold text-[#10231A]">
                  {isCustom ? t.calculator.cart.customTitle : copy!.title}
                </p>

                {isCustom ? (
                  <CustomChecklist contents={customContents} />
                ) : (
                  <>
                    <p className="mt-3 text-[17px] leading-snug text-[#10231A]/65">{copy!.desc}</p>
                    <p className="mt-3 text-[17px] font-medium text-[#10231A]/50">{pkg!.hours} ч.</p>
                  </>
                )}

                <div className="mt-5 border-t border-black/[0.07] pt-5">
                  <PriceTag
                    price={price}
                    discountedPrice={discounted}
                    payToday={cart.payToday}
                    currency={currency}
                    size="lg"
                  />
                  <AnimatePresence mode="wait" initial={false}>
                    <motion.p
                      key={monthly}
                      initial={{ opacity: 0, y: 4 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -4 }}
                      transition={{ duration: 0.2 }}
                      className="mt-2 text-[17px] font-medium text-[#10231A]/65"
                    >
                      {t.calculator.cart.perMonth.replace("{amount}", monthly.toLocaleString("ru-RU"))}
                    </motion.p>
                  </AnimatePresence>
                </div>
              </div>
            </motion.div>
          );
        })}
      </div>

      <div className="mt-2 flex items-center gap-5">
        <StepButton label="prev" onClick={() => step(-1)}>
          <ChevronLeft size={22} />
        </StepButton>
        <div className="flex gap-2">
          {SLOTS.map((id, i) => (
            <button
              key={id}
              type="button"
              aria-label={id}
              onClick={() => select(id)}
              className={`h-2.5 rounded-full transition-all duration-300 ${
                i === activeIndex ? "w-7 bg-[#4FCB73]" : "w-2.5 bg-black/15"
              }`}
            />
          ))}
        </div>
        <StepButton label="next" onClick={() => step(1)}>
          <ChevronRight size={22} />
        </StepButton>
      </div>
    </div>
  );
}

/** The only place the interactive cart-builder appears — inside the Custom card. */
function CustomChecklist({ contents }: { contents: CartContents }) {
  const dispatch = useSimDispatch();
  const { t } = useSimLang();
  const s = t.calculator.cart;
  const update = (patch: Partial<CartContents>) => dispatch({ type: "UPDATE_CART", patch });

  return (
    <div className="mt-4 flex flex-col gap-2">
      <Check checked={contents.theory} onChange={(v) => update({ theory: v })} label={s.theory} />
      <Check checked={contents.med073} onChange={(v) => update({ med073: v })} label={s.med073} />
      <Check checked={contents.pdd} onChange={(v) => update({ pdd: v })} label={s.pdd} />

      <div className="flex items-center justify-between rounded-xl border border-black/[0.06] bg-[#F6F8F7] px-4 py-2">
        <span className="text-[17px] text-[#10231A]/85">{s.hours}</span>
        <div className="flex items-center gap-2">
          <Stepper onClick={() => update({ hours: Math.max(0, contents.hours - 1) })}>−</Stepper>
          <span className="w-8 text-center text-[18px] font-bold text-[#10231A]">{contents.hours}</span>
          <Stepper onClick={() => update({ hours: contents.hours + 1 })}>+</Stepper>
        </div>
      </div>
    </div>
  );
}

function Check({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-black/[0.06] bg-[#F6F8F7] px-4 py-2.5 text-[17px] text-[#10231A]/85">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="h-5 w-5 accent-[#1C8A42]"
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
      className="flex h-8 w-8 items-center justify-center rounded-full bg-black/5 text-[18px] text-[#10231A] hover:bg-black/10"
    >
      {children}
    </button>
  );
}

function StepButton({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className="flex h-11 w-11 items-center justify-center rounded-full border border-black/15 bg-white text-[#10231A]/75 shadow-sm transition-colors hover:border-[#1C8A42] hover:text-[#1C8A42]"
    >
      {children}
    </button>
  );
}
