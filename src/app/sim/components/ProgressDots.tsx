"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { useSimDispatch, useSimState } from "../state/sim-context";
import { SCREEN_ORDER } from "@/lib/sim/screens";

export function ProgressDots({ onStep }: { onStep: (delta: 1 | -1) => void }) {
  const { screen } = useSimState();
  const dispatch = useSimDispatch();
  const index = SCREEN_ORDER.indexOf(screen);
  const isFirst = index === 0;
  const isLast = index === SCREEN_ORDER.length - 1;

  return (
    <div className="absolute left-1/2 top-5 z-30 flex -translate-x-1/2 items-center gap-4">
      <NavArrow disabled={isFirst} onClick={() => onStep(-1)} label="prev">
        <ChevronLeft size={22} />
      </NavArrow>

      <div className="flex gap-3">
        {SCREEN_ORDER.map((s, i) => (
          <button
            key={s}
            type="button"
            aria-label={s}
            onClick={() => dispatch({ type: "GO_TO_SCREEN", screen: s })}
            className={`h-3 rounded-full transition-all duration-300 ${
              i === index ? "w-8 bg-[#4FCB73]" : i < index ? "w-3 bg-[#10231A]/45" : "w-3 bg-[#10231A]/15"
            }`}
          />
        ))}
      </div>

      <NavArrow disabled={isLast} onClick={() => onStep(1)} label="next">
        <ChevronRight size={22} />
      </NavArrow>
    </div>
  );
}

function NavArrow({
  disabled,
  onClick,
  label,
  children,
}: {
  disabled: boolean;
  onClick: () => void;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className="flex h-11 w-11 items-center justify-center rounded-full border border-black/15 bg-white text-[#10231A]/75 shadow-sm transition-all hover:border-[#1C8A42] hover:text-[#1C8A42] disabled:pointer-events-none disabled:opacity-25"
    >
      {children}
    </button>
  );
}
