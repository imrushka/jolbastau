"use client";

import { useSimDispatch, useSimState } from "../../state/sim-context";
import { useSimLang } from "../../state/use-sim-lang";
import { SIM_CONFIG } from "@/lib/sim/config";
import { InfoPopover } from "../../components/ui/InfoPopover";
import { text } from "../../styles";

export function PriceList() {
  const { cart } = useSimState();
  const dispatch = useSimDispatch();
  const { t } = useSimLang();
  const s = t.calculator.price;
  const currency = SIM_CONFIG.currency;

  return (
    <div className="flex h-full flex-col gap-8 overflow-hidden">
      <h2 className={text.label}>{s.title}</h2>

      <Category label={s.categoryTheory}>
        <Row
          label={s.theory}
          price={SIM_CONFIG.separate.theory}
          currency={currency}
          info={t.journeySteps.certificate.bullets[0]}
          onClick={() => dispatch({ type: "UPDATE_CART", patch: { theory: true } })}
        />
      </Category>

      <Category label={s.categoryDocs}>
        <Row
          label={s.med073}
          price={SIM_CONFIG.separate.med073}
          currency={currency}
          info={t.journeySteps.med073.bullets[0]}
          onClick={() => dispatch({ type: "UPDATE_CART", patch: { med073: true } })}
        />
        <Row
          label={s.pdd}
          price={SIM_CONFIG.separate.pdd}
          currency={currency}
          info={t.journeySteps.pdd.bullets[0]}
          onClick={() => dispatch({ type: "UPDATE_CART", patch: { pdd: true } })}
        />
      </Category>

      <Category label={s.categoryPractice}>
        <Row
          label={s.hour}
          price={SIM_CONFIG.separate.hour}
          currency={currency}
          info={t.journeySteps.practiceExam.bullets[0]}
          onClick={() => dispatch({ type: "UPDATE_CART", patch: { hours: cart.hours + 1 } })}
        />
      </Category>
    </div>
  );
}

function Category({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="text-[13px] font-semibold uppercase tracking-[0.1em] text-[#10231A]/40">{label}</p>
      <div className="mt-2 flex flex-col gap-2">{children}</div>
    </div>
  );
}

function Row({
  label,
  price,
  currency,
  info,
  onClick,
}: {
  label: string;
  price: number;
  currency: string;
  info: string;
  onClick: () => void;
}) {
  return (
    <div className="sim-glow flex items-center justify-between gap-3 rounded-xl border border-black/[0.06] bg-white px-5 py-5">
      <button type="button" onClick={onClick} className="flex-1 text-left text-[20px] text-[#10231A]/85">
        {label}
      </button>
      <span className="text-[20px] font-semibold text-[#10231A]">
        {price.toLocaleString("ru-RU")} {currency}
      </span>
      <InfoPopover>{info}</InfoPopover>
    </div>
  );
}
