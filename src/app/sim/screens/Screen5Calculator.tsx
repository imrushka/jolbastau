"use client";

import { useEffect } from "react";
import { useSimDispatch, useSimState } from "../state/sim-context";
import { computePrice } from "@/lib/sim/pricing";
import { SIM_CONFIG } from "@/lib/sim/config";
import { CalculatorTimeline } from "./calculator/CalculatorTimeline";
import { PriceList } from "./calculator/PriceList";
import { Cart } from "./calculator/Cart";

export function Screen5Calculator() {
  const { cart } = useSimState();
  const dispatch = useSimDispatch();

  useEffect(() => {
    dispatch({ type: "ENTER_CALCULATOR" });
  }, [dispatch]);

  const result = computePrice(
    { theory: cart.theory, med073: cart.med073, pdd: cart.pdd, hours: cart.hours, transmission: cart.transmission },
    SIM_CONFIG,
  );

  return (
    <div className="flex h-full flex-col gap-4 px-12 pb-6 pt-24">
      <CalculatorTimeline result={result} />

      <div className="grid flex-1 grid-cols-[1fr_1.3fr] gap-5 overflow-hidden">
        <div className="overflow-hidden rounded-[24px] border border-white/[0.08] bg-white/[0.035] p-6">
          <PriceList />
        </div>
        <div className="overflow-hidden rounded-[24px] border border-white/[0.08] bg-white/[0.035] p-6">
          <Cart result={result} />
        </div>
      </div>
    </div>
  );
}
