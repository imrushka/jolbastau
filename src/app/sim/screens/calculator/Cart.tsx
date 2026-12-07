"use client";

import { motion } from "framer-motion";
import { useSimDispatch, useSimState } from "../../state/sim-context";
import { useSimLang } from "../../state/use-sim-lang";
import { SIM_CONFIG } from "@/lib/sim/config";
import { computePrice } from "@/lib/sim/pricing";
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

export function Cart() {
  const { answers, cart } = useSimState();
  const dispatch = useSimDispatch();
  const { t } = useSimLang();
  const s = t.calculator.cart;

  const result = computePrice(cart, SIM_CONFIG);
  const lowHours =
    answers.experience === "none" && cart.hours > 0 && cart.hours < SIM_CONFIG.lowHoursWarning.ifNoExperienceBelow;
  const theoryOnlyUpsell = cart.theory && cart.hours === 0;
  const betterPackage = result.matchedPackageId !== "custom" && result.actualHours > cart.hours;
  const startTheory = SIM_CONFIG.theoryPackages.find((p) => p.id === "start")!;
  const bumpItem = result.lineItems.find(
    (li) => li.labelKey === "theoryPackage" || li.labelKey === "practicePackage",
  );

  return (
    <div className="flex h-full flex-col gap-5 overflow-hidden">
      <div className="flex items-center justify-between">
        <h2 className={text.label}>{s.title}</h2>
        <PayPill />
      </div>

      <div className="flex min-h-0 flex-1 items-center">
        <Roulette />
      </div>

      <div className="flex flex-col gap-3">
        {lowHours && (
          <Hint tone="warn">
            <span>{s.lowHoursWarning.replace("{n}", String(SIM_CONFIG.lowHoursWarning.ifNoExperienceBelow))}</span>
            <HintButton onClick={() => dispatch({ type: "UPDATE_CART", patch: { hours: SIM_CONFIG.lowHoursWarning.recommend } })}>
              {s.pickHours.replace("{n}", String(SIM_CONFIG.lowHoursWarning.recommend))}
            </HintButton>
          </Hint>
        )}

        {theoryOnlyUpsell && (
          <Hint tone="neutral">
            <span>
              {s.theoryOnlyHint
                .replace("{price}", (startTheory.price - SIM_CONFIG.separate.theory).toLocaleString("ru-RU"))
                .replace("{hours}", String(startTheory.hours))}
            </span>
            <HintButton onClick={() => dispatch({ type: "SELECT_SLOT", slot: "start" })}>{s.add}</HintButton>
          </Hint>
        )}

        {betterPackage && bumpItem && (
          <Hint tone="good">
            <span>
              {s.betterPackage
                .replace("{name}", packageTitle(bumpItem.id.split(":")[1], bumpItem.labelKey as "theoryPackage" | "practicePackage", t))
                .replace("{hours}", String(result.actualHours))
                .replace("{price}", bumpItem.price.toLocaleString("ru-RU"))
                .replace("{reqHours}", String(cart.hours))
                .replace("{reqPrice}", (cart.hours * SIM_CONFIG.separate.hour).toLocaleString("ru-RU"))}
            </span>
          </Hint>
        )}
      </div>
    </div>
  );
}

/** Both choices always visible; a gold highlight slides under the active one. */
function PayPill() {
  const { cart } = useSimState();
  const dispatch = useSimDispatch();
  const { t } = useSimLang();
  const s = t.calculator.cart;
  const options = [
    { value: true, label: s.payTodayShort },
    { value: false, label: s.payLaterShort },
  ];

  return (
    <div className="relative grid grid-cols-2 rounded-full border border-black/10 bg-[#F6F8F7] p-1">
      <motion.span
        aria-hidden
        className="absolute bottom-1 top-1 w-[calc(50%-4px)] rounded-full bg-[#F0B429] shadow-sm"
        initial={false}
        animate={{ left: cart.payToday ? 4 : "calc(50% + 0px)" }}
        transition={{ type: "spring", stiffness: 420, damping: 34 }}
      />
      {options.map((o) => {
        const active = cart.payToday === o.value;
        return (
          <button
            key={String(o.value)}
            type="button"
            aria-pressed={active}
            onClick={() => dispatch({ type: "SET_PAY_TODAY", payToday: o.value })}
            className={`relative z-10 min-w-[170px] rounded-full px-6 py-2.5 text-[17px] font-semibold transition-colors ${
              active ? "text-[#3d2a00]" : "text-[#10231A]/55 hover:text-[#10231A]"
            }`}
          >
            {o.label}
          </button>
        );
      })}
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
  return (
    <div className={`flex items-center justify-between gap-4 rounded-xl border px-4 py-3 text-[15px] ${palette}`}>
      {children}
    </div>
  );
}

function HintButton({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="shrink-0 rounded-lg border border-current/30 bg-white px-3 py-1.5 text-[14px] font-semibold hover:bg-black/5"
    >
      {children}
    </button>
  );
}
