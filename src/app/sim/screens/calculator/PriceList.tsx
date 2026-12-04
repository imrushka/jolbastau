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

  const addHour = () => dispatch({ type: "UPDATE_CART", patch: { hours: cart.hours + 1 } });
  const hover = (id: string | null) => dispatch({ type: "SET_HOVERED_BAR", id });

  return (
    <div className="sim-scrollbar flex h-full flex-col gap-5 overflow-y-auto pr-1">
      <h2 className={text.label}>{s.title}</h2>

      <Category label={s.categoryTheory}>
        <Row
          barId="theory"
          label={s.theory}
          price={SIM_CONFIG.separate.theory}
          currency={currency}
          info={t.journeySteps.certificate.bullets[0]}
          onHover={hover}
          onClick={() => dispatch({ type: "UPDATE_CART", patch: { theory: true, mode: "withTheory" } })}
        />
      </Category>

      <Category label={s.categoryDocs}>
        <Row
          barId="med073"
          label={s.med073}
          price={SIM_CONFIG.separate.med073}
          currency={currency}
          info={t.journeySteps.med073.bullets[0]}
          onHover={hover}
          onClick={() => dispatch({ type: "UPDATE_CART", patch: { med073: true } })}
        />
        <Row
          barId="pdd"
          label={s.pdd}
          price={SIM_CONFIG.separate.pdd}
          currency={currency}
          info={t.journeySteps.pdd.bullets[0]}
          onHover={hover}
          onClick={() => dispatch({ type: "UPDATE_CART", patch: { pdd: true } })}
        />
      </Category>

      <Category label={s.categoryPractice}>
        <Row
          barId="practiceHours"
          label={s.hourAuto}
          price={SIM_CONFIG.separate.hour.auto}
          currency={currency}
          info={t.journeySteps.practiceExam.bullets[0]}
          onHover={hover}
          onClick={() => {
            dispatch({ type: "UPDATE_CART", patch: { transmission: "auto" } });
            addHour();
          }}
        />
        <Row
          barId="practiceHours"
          label={s.hourManual}
          price={SIM_CONFIG.separate.hour.manual}
          currency={currency}
          info={t.journeySteps.practiceExam.bullets[0]}
          onHover={hover}
          onClick={() => {
            dispatch({ type: "UPDATE_CART", patch: { transmission: "manual" } });
            addHour();
          }}
        />
      </Category>
    </div>
  );
}

function Category({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="text-[12px] font-semibold uppercase tracking-[0.1em] text-white/35">{label}</p>
      <div className="mt-2 flex flex-col gap-2">{children}</div>
    </div>
  );
}

function Row({
  label,
  price,
  currency,
  info,
  barId,
  onHover,
  onClick,
}: {
  label: string;
  price: number;
  currency: string;
  info: string;
  barId: string;
  onHover: (id: string | null) => void;
  onClick: () => void;
}) {
  return (
    <div
      onMouseEnter={() => onHover(barId)}
      onMouseLeave={() => onHover(null)}
      className="sim-glow flex items-center justify-between gap-2 rounded-xl border border-white/[0.06] bg-white/[0.02] px-4 py-3"
    >
      <button type="button" onClick={onClick} className="flex-1 text-left text-[16px] text-white/85">
        {label}
      </button>
      <span className="text-[16px] font-semibold text-white">
        {price.toLocaleString("ru-RU")} {currency}
      </span>
      <InfoPopover>{info}</InfoPopover>
    </div>
  );
}
