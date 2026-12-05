"use client";

import { AnimatePresence, motion } from "framer-motion";

interface PriceTagProps {
  price: number;
  discountedPrice: number;
  payToday: boolean;
  currency: string;
  size?: "lg" | "md";
}

export function PriceTag({ price, discountedPrice, payToday, currency, size = "lg" }: PriceTagProps) {
  const big = size === "lg" ? "text-[36px]" : "text-[22px]";
  const small = size === "lg" ? "text-[18px]" : "text-[14px]";

  return (
    <div className="flex items-baseline gap-3">
      <AnimatePresence mode="popLayout">
        {payToday && (
          <motion.span
            key="original"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className={`sim-strike ${small} text-[#10231A]/40`}
          >
            {price.toLocaleString("ru-RU")} {currency}
          </motion.span>
        )}
      </AnimatePresence>
      <motion.span
        key={payToday ? discountedPrice : price}
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.25 }}
        className={`${big} font-bold text-[#1C8A42]`}
      >
        {(payToday ? discountedPrice : price).toLocaleString("ru-RU")} {currency}
      </motion.span>
    </div>
  );
}
