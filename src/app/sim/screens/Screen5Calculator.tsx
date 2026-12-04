"use client";

import { useEffect } from "react";
import { useSimDispatch, useSimState } from "../state/sim-context";
import { computePrice } from "@/lib/sim/pricing";
import { SIM_CONFIG } from "@/lib/sim/config";
import { TimelineBar } from "./calculator/TimelineBar";
import { PriceList } from "./calculator/PriceList";
import { Cart } from "./calculator/Cart";
import { Totals } from "./calculator/Totals";
import { PackagesRow } from "./calculator/PackagesRow";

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
    <div className="flex h-full flex-col gap-4 px-10 pb-6 pt-24">
      <TimelineBar result={result} />

      <div className="grid flex-1 grid-cols-[1fr_1.4fr_0.8fr] gap-4 overflow-hidden">
        <div className="overflow-hidden rounded-2xl bg-white/5 p-5">
          <PriceList />
        </div>
        <div className="overflow-hidden rounded-2xl bg-white/5 p-5">
          <Cart result={result} />
        </div>
        <div className="overflow-hidden rounded-2xl bg-white/5 p-5">
          <Totals result={result} />
        </div>
      </div>

      <PackagesRow result={result} />
    </div>
  );
}
