"use client";

import { useSimDispatch, useSimState } from "../../state/sim-context";
import { useSimLang } from "../../state/use-sim-lang";
import { SIM_CONFIG } from "@/lib/sim/config";
import { InfoPopover } from "../../components/ui/InfoPopover";

export function PriceList() {
  const { cart } = useSimState();
  const dispatch = useSimDispatch();
  const { t } = useSimLang();
  const s = t.calculator.price;
  const currency = SIM_CONFIG.currency;

  const addHour = () => dispatch({ type: "UPDATE_CART", patch: { hours: cart.hours + 1 } });

  return (
    <div className="flex h-full flex-col gap-4 overflow-hidden">
      <h2 className="text-[20px] font-semibold text-white/80">{s.title}</h2>

      <Category label={s.categoryTheory}>
        <Row
          label={s.theory}
          price={SIM_CONFIG.separate.theory}
          currency={currency}
          info={t.journeyFull.steps.certificate.p1}
          onClick={() => dispatch({ type: "UPDATE_CART", patch: { theory: true, mode: "withTheory" } })}
        />
      </Category>

      <Category label={s.categoryDocs}>
        <Row
          label={s.med073}
          price={SIM_CONFIG.separate.med073}
          currency={currency}
          info={t.journeyFull.steps.med073.p1}
          onClick={() => dispatch({ type: "UPDATE_CART", patch: { med073: true } })}
        />
        <Row
          label={s.pdd}
          price={SIM_CONFIG.separate.pdd}
          currency={currency}
          info={t.journeyFull.steps.pdd.p1}
          onClick={() => dispatch({ type: "UPDATE_CART", patch: { pdd: true } })}
        />
      </Category>

      <Category label={s.categoryPractice}>
        <Row
          label={s.hourAuto}
          price={SIM_CONFIG.separate.hour.auto}
          currency={currency}
          info={t.journeyFull.steps.practiceExam.p1}
          onClick={() => {
            dispatch({ type: "UPDATE_CART", patch: { transmission: "auto" } });
            addHour();
          }}
        />
        <Row
          label={s.hourManual}
          price={SIM_CONFIG.separate.hour.manual}
          currency={currency}
          info={t.journeyFull.steps.practiceExam.p1}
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
      <p className="text-[14px] font-semibold uppercase tracking-wide text-white/40">{label}</p>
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
    <div className="flex items-center justify-between gap-2 rounded-xl bg-white/5 px-4 py-3 hover:bg-white/10">
      <button type="button" onClick={onClick} className="flex-1 text-left text-[18px]">
        {label}
      </button>
      <span className="text-[18px] font-semibold">
        {price.toLocaleString("ru-RU")} {currency}
      </span>
      <InfoPopover>{info}</InfoPopover>
    </div>
  );
}
