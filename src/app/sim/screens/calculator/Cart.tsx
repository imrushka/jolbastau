"use client";

import { motion } from "framer-motion";
import { useSimDispatch, useSimState } from "../../state/sim-context";
import { useSimLang } from "../../state/use-sim-lang";
import { SIM_CONFIG } from "@/lib/sim/config";
import { computePrice } from "@/lib/sim/pricing";
import { CUSTOM_SLOT } from "@/lib/sim/reducer";
import { Roulette } from "../../components/ui/Roulette";
import { text } from "../../styles";

function packageTitle(id: string, t: ReturnType<typeof useSimLang>["t"]): string {
  const group = t.calculator.packages.theory;
  return group[id as keyof typeof group]?.title ?? id;
}

export function Cart() {
  const { answers, cart } = useSimState();
  const dispatch = useSimDispatch();
  const { t } = useSimLang();
  const s = t.calculator.cart;

  const packages = SIM_CONFIG.packages[cart.format];
  const result = computePrice(cart, SIM_CONFIG, cart.format);
  const lowHours =
    answers.experience === "none" && cart.hours > 0 && cart.hours < SIM_CONFIG.lowHoursWarning.ifNoExperienceBelow;
  // A ready package without driving (online «Старт»): point to the nearest package that has it.
  const withDriving = packages.find((p) => p.hours > 0);
  const noDriving = cart.slot !== CUSTOM_SLOT && cart.hours === 0 && !!withDriving;
  // Building a custom set with theory only: the first package may add driving for a little more.
  const first = packages[0];
  const theoryOnlyUpsell = cart.slot === CUSTOM_SLOT && cart.theory && cart.hours === 0 && first.hours > 0 && first.price > SIM_CONFIG.separate.theory;
  const betterPackage = result.matchedPackageId !== "custom" && result.actualHours > cart.hours;
  const bumpItem = result.lineItems.find((li) => li.labelKey === "theoryPackage");

  return (
    <div className="flex h-full flex-col gap-5 overflow-hidden">
      <div className="flex items-center justify-between">
        <h2 className={text.label}>{s.title}</h2>
        <Pill
          value={cart.format}
          onChange={(format) => dispatch({ type: "SET_FORMAT", format })}
          options={[{ value: "offline", label: s.formatOffline }, { value: "online", label: s.formatOnline }]}
          color="#4FCB73"
          activeText="text-[#0B3D1F]"
        />
        <Pill
          value={cart.payToday}
          onChange={(payToday) => dispatch({ type: "SET_PAY_TODAY", payToday })}
          options={[{ value: true, label: s.payTodayShort }, { value: false, label: s.payLaterShort }]}
          color="#F0B429"
          activeText="text-[#3d2a00]"
        />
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

        {noDriving && withDriving && (
          <Hint tone="warn">
            <span>{s.noDrivingHint.replace("{name}", packageTitle(withDriving.id, t)).replace("{hours}", String(withDriving.hours))}</span>
            <HintButton onClick={() => dispatch({ type: "SELECT_SLOT", slot: withDriving.id })}>{s.choose.replace("{name}", packageTitle(withDriving.id, t))}</HintButton>
          </Hint>
        )}

        {theoryOnlyUpsell && (
          <Hint tone="neutral">
            <span>
              {s.theoryOnlyHint
                .replace("{price}", (first.price - SIM_CONFIG.separate.theory).toLocaleString("ru-RU"))
                .replace("{hours}", String(first.hours))}
            </span>
            <HintButton onClick={() => dispatch({ type: "SELECT_SLOT", slot: first.id })}>{s.add}</HintButton>
          </Hint>
        )}

        {betterPackage && bumpItem && (
          <Hint tone="good">
            <span>
              {s.betterPackage
                .replace("{name}", packageTitle(bumpItem.id.split(":")[1], t))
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

/** A two-way switch: both choices always visible, a coloured highlight slides under the active one. */
function Pill<T extends string | boolean>({ value, onChange, options, color, activeText }: {
  value: T; onChange: (v: T) => void; options: [{ value: T; label: string }, { value: T; label: string }]; color: string; activeText: string;
}) {
  const firstActive = value === options[0].value;
  return (
    <div className="relative grid grid-cols-2 rounded-full border border-black/10 bg-[#F6F8F7] p-1">
      <motion.span
        aria-hidden
        className="absolute bottom-1 top-1 w-[calc(50%-4px)] rounded-full shadow-sm"
        style={{ backgroundColor: color }}
        initial={false}
        animate={{ left: firstActive ? 4 : "calc(50% + 0px)" }}
        transition={{ type: "spring", stiffness: 420, damping: 34 }}
      />
      {options.map((o) => {
        const active = value === o.value;
        return (
          <button
            key={String(o.value)}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(o.value)}
            className={`relative z-10 min-w-[170px] rounded-full px-6 py-2.5 text-[17px] font-semibold transition-colors ${active ? activeText : "text-[#10231A]/55 hover:text-[#10231A]"}`}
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
