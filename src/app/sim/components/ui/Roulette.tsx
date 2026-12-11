"use client";

import { AnimatePresence, motion } from "framer-motion";
import { Check, ChevronLeft, ChevronRight, Minus } from "lucide-react";
import { useSimDispatch, useSimState } from "../../state/sim-context";
import { useSimLang } from "../../state/use-sim-lang";
import { SIM_CONFIG } from "@/lib/sim/config";
import { applyDiscount, computePrice, monthlyPayment, pluralForm } from "@/lib/sim/pricing";
import { CUSTOM_SLOT } from "@/lib/sim/reducer";
import { PriceTag } from "./PriceTag";
import type { CartContents } from "@/lib/sim/types";

const CARD_WIDTH = 540;
const CARD_GAP = 600;
// Both formats have the same package names, so the cards keep their places when the format is switched.
const SLOTS = [...SIM_CONFIG.packages.offline.map((p) => p.id), CUSTOM_SLOT];
/** Hour blocks always show at least this many slots, so packages compare at a glance. */
const HOUR_SCALE = Math.max(...Object.values(SIM_CONFIG.packages).flat().map((p) => p.hours));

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
  const s = t.calculator.cart;
  const currency = SIM_CONFIG.currency;

  const activeIndex = Math.max(0, SLOTS.indexOf(cart.slot));
  const select = (slot: string) => dispatch({ type: "SELECT_SLOT", slot });
  const step = (delta: 1 | -1) => select(SLOTS[(activeIndex + delta + SLOTS.length) % SLOTS.length]);

  const customContents: CartContents = cart.customDraft ?? { theory: cart.theory, med073: cart.med073, pdd: cart.pdd, hours: cart.hours };
  const customResult = computePrice(customContents, SIM_CONFIG, cart.format);
  const theoryLabel = cart.format === "online" ? s.theoryOnline : s.theoryFull;

  return (
    <div className="flex w-full flex-col items-center">
      <div
        className="relative h-[730px] w-full overflow-hidden"
        style={{
          maskImage: "linear-gradient(to right, transparent, black 12%, black 88%, transparent)",
          WebkitMaskImage: "linear-gradient(to right, transparent, black 12%, black 88%, transparent)",
        }}
      >
        {SLOTS.map((id, i) => {
          const offset = ringOffset(i, activeIndex);
          const front = offset === 0;
          const parked = Math.abs(offset) > 1;
          const isCustom = id === CUSTOM_SLOT;
          const pkg = SIM_CONFIG.packages[cart.format].find((p) => p.id === id);

          const contents: CartContents = isCustom
            ? customContents
            : { theory: pkg!.includes.includes("theory"), med073: pkg!.includes.includes("med073"), pdd: pkg!.includes.includes("pdd"), hours: pkg!.hours };
          const price = isCustom ? customResult.total : pkg!.price;
          const discounted = isCustom ? customResult.totalWithDiscount : applyDiscount(pkg!.price, SIM_CONFIG);
          const shown = cart.payToday ? discounted : price;
          const monthly = monthlyPayment(shown, SIM_CONFIG);
          const title = isCustom ? s.customTitle : t.calculator.packages.theory[id as keyof typeof t.calculator.packages.theory].title;

          return (
            <motion.div
              key={id}
              initial={false}
              animate={{
                x: parked ? 0 : offset * CARD_GAP,
                y: "-50%",
                scale: front ? 1 : parked ? 0.6 : 0.86,
                opacity: front ? 1 : parked ? 0 : 0.55,
              }}
              transition={{ type: "spring", stiffness: 210, damping: 26 }}
              style={{ width: CARD_WIDTH, marginLeft: -CARD_WIDTH / 2, zIndex: front ? 3 : parked ? 1 : 2 }}
              onClick={front ? undefined : () => select(id)}
              className={`absolute left-1/2 top-1/2 flex flex-col rounded-[28px] border bg-white p-7 ${
                front ? "border-[#1C8A42]/60 shadow-[0_18px_40px_-18px_rgba(28,138,66,0.45)]" : "cursor-pointer border-black/10"
              } ${parked ? "pointer-events-none" : ""}`}
            >
              {!isCustom && pkg?.badge && (
                <span className="absolute -top-3 right-6 rounded-full bg-[#4FCB73] px-3 py-1 text-[13px] font-bold text-[#0B3D1F]">
                  {t.calculator.packages.best}
                </span>
              )}

              <div className={front ? "" : "pointer-events-none"}>
                <p className="text-[30px] font-bold leading-none text-[#10231A]">{title}</p>

                <HourMeter hours={contents.hours} animate={front} label={`${s.hoursWord[pluralForm(contents.hours)]} ${s.driving}`} />

                {isCustom ? (
                  <>
                    <CustomChecklist contents={customContents} theoryLabel={theoryLabel} />
                    {front && <SameAsPackage contents={customContents} onChoose={select} />}
                  </>
                ) : (
                  <ul className="mt-5 flex flex-col gap-2.5">
                    <Feature on={contents.theory}>{theoryLabel}</Feature>
                    <Feature on={contents.hours > 0}>{contents.hours > 0 ? `${contents.hours} ${s.hoursWord[pluralForm(contents.hours)]} ${s.driving}` : s.noDriving}</Feature>
                    <Feature on={contents.pdd}>{s.pdd}</Feature>
                    <Feature on={contents.med073}>{s.med073}</Feature>
                    <Feature on={contents.hours > 0}>{s.autodrom}</Feature>
                  </ul>
                )}

                <div className="mt-5 border-t border-black/[0.07] pt-5">
                  <PriceTag price={price} discountedPrice={discounted} payToday={cart.payToday} currency={currency} size="lg" />
                  <AnimatePresence mode="wait" initial={false}>
                    <motion.p
                      key={monthly}
                      initial={{ opacity: 0, y: 4 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -4 }}
                      transition={{ duration: 0.2 }}
                      className="mt-1.5 text-[17px] font-medium text-[#10231A]/65"
                    >
                      {s.perMonth.replace("{amount}", monthly.toLocaleString("ru-RU"))}
                    </motion.p>
                  </AnimatePresence>
                </div>
              </div>
            </motion.div>
          );
        })}
      </div>

      <div className="mt-1 flex items-center gap-5">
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
              className={`h-2.5 rounded-full transition-all duration-300 ${i === activeIndex ? "w-7 bg-[#4FCB73]" : "w-2.5 bg-black/15"}`}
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

/**
 * The eye-catcher: a big hour count plus one block per hour, so a bigger package
 * visibly "fills up" more. Blocks fill in one by one when the card comes to the front.
 */
function HourMeter({ hours, animate, label }: { hours: number; animate: boolean; label: string }) {
  const slots = Math.max(HOUR_SCALE, hours);
  return (
    <div className="mt-5 rounded-2xl bg-gradient-to-br from-[#4FCB73]/15 to-[#4FCB73]/5 px-5 py-4">
      <div className="flex items-baseline gap-2">
        <AnimatePresence mode="popLayout" initial={false}>
          <motion.span
            key={hours}
            initial={{ opacity: 0, y: 10, scale: 0.9 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -10 }}
            transition={{ type: "spring", stiffness: 320, damping: 24 }}
            className="text-[64px] font-extrabold leading-none tracking-tight text-[#1C8A42]"
          >
            {hours}
          </motion.span>
        </AnimatePresence>
        <span className="text-[20px] font-semibold text-[#10231A]/70">{label}</span>
      </div>
      <div className="mt-3 flex gap-1.5">
        {Array.from({ length: slots }, (_, i) => {
          const filled = i < hours;
          return (
            <motion.span
              key={i}
              initial={false}
              animate={{
                backgroundColor: filled ? "#1C8A42" : "rgba(16,35,26,0.10)",
                scaleY: filled && animate ? [0.4, 1] : 1,
              }}
              transition={{ delay: animate && filled ? i * 0.06 : 0, duration: 0.3 }}
              className="h-3 flex-1 origin-bottom rounded-full"
            />
          );
        })}
      </div>
    </div>
  );
}

/** Included items get a green check; missing ones are faded and struck through. */
function Feature({ on, children }: { on: boolean; children: React.ReactNode }) {
  return (
    <li className={`flex items-center gap-3 text-[18px] leading-snug ${on ? "text-[#10231A]/85" : "text-[#10231A]/30 line-through"}`}>
      <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full ${on ? "bg-[#4FCB73] text-white" : "bg-black/[0.06] text-[#10231A]/35"}`}>
        {on ? <Check size={15} strokeWidth={3} /> : <Minus size={14} strokeWidth={3} />}
      </span>
      {children}
    </li>
  );
}

/** When the custom set is exactly a ready package, point the customer to that package. */
function SameAsPackage({ contents, onChoose }: { contents: CartContents; onChoose: (id: string) => void }) {
  const { t } = useSimLang();
  const { cart } = useSimState();
  const s = t.calculator.cart;
  const match = SIM_CONFIG.packages[cart.format].find(
    (p) =>
      p.hours === contents.hours &&
      p.includes.includes("theory") === contents.theory &&
      p.includes.includes("pdd") === contents.pdd &&
      p.includes.includes("med073") === contents.med073,
  );
  if (!match) return null;
  const name = t.calculator.packages.theory[match.id as keyof typeof t.calculator.packages.theory].title;
  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      className="mt-3 flex items-center justify-between gap-3 rounded-xl border border-[#F0B429]/40 bg-[#F0B429]/12 px-4 py-2.5"
    >
      <span className="text-[15px] font-medium leading-snug text-[#7a5208]">{s.sameAsPackage.replace("{name}", name)}</span>
      <button
        type="button"
        onClick={() => onChoose(match.id)}
        className="shrink-0 rounded-lg bg-[#F0B429] px-3 py-1.5 text-[14px] font-bold text-[#3d2a00] hover:brightness-95"
      >
        {s.choose.replace("{name}", name)}
      </button>
    </motion.div>
  );
}

/** The only place the interactive cart-builder appears — inside the Custom card. */
function CustomChecklist({ contents, theoryLabel }: { contents: CartContents; theoryLabel: string }) {
  const dispatch = useSimDispatch();
  const { t } = useSimLang();
  const s = t.calculator.cart;
  const update = (patch: Partial<CartContents>) => dispatch({ type: "UPDATE_CART", patch });

  return (
    <div className="mt-4 flex flex-col gap-2">
      <Check2 checked={contents.theory} onChange={(v) => update({ theory: v })} label={theoryLabel} />
      <Check2 checked={contents.pdd} onChange={(v) => update({ pdd: v })} label={s.pdd} />
      <Check2 checked={contents.med073} onChange={(v) => update({ med073: v })} label={s.med073} />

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

function Check2({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-black/[0.06] bg-[#F6F8F7] px-4 py-2.5 text-[17px] text-[#10231A]/85">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="h-5 w-5 accent-[#1C8A42]" />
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
