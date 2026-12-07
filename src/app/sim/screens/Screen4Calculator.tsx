"use client";

import { PriceList } from "./calculator/PriceList";
import { Cart } from "./calculator/Cart";
import { layout } from "../styles";

export function Screen4Calculator() {
  return (
    <div className={`grid h-full grid-cols-[0.8fr_1.6fr] gap-6 ${layout.page}`}>
      <div className="min-h-0 rounded-[24px] border border-black/[0.08] bg-white p-8">
        <PriceList />
      </div>
      <div className="min-h-0 rounded-[24px] border border-black/[0.08] bg-white p-8">
        <Cart />
      </div>
    </div>
  );
}
