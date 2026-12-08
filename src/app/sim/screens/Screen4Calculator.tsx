"use client";

import { Cart } from "./calculator/Cart";
import { layout } from "../styles";

export function Screen4Calculator() {
  return (
    <div className={`h-full ${layout.page}`}>
      <div className="h-full min-h-0 rounded-[24px] border border-black/[0.08] bg-white px-8 py-7">
        <Cart />
      </div>
    </div>
  );
}
