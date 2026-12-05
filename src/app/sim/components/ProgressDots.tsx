"use client";

import { useSimDispatch, useSimState } from "../state/sim-context";
import { SCREEN_ORDER } from "@/lib/sim/screens";

export function ProgressDots() {
  const { screen } = useSimState();
  const dispatch = useSimDispatch();
  const index = SCREEN_ORDER.indexOf(screen);

  return (
    <div className="fixed left-1/2 top-6 z-30 flex -translate-x-1/2 gap-3">
      {SCREEN_ORDER.map((s, i) => (
        <button
          key={s}
          type="button"
          aria-label={s}
          onClick={() => dispatch({ type: "GO_TO_SCREEN", screen: s })}
          className={`h-3 w-3 rounded-full transition-colors ${
            i === index ? "bg-[#4FCB73]" : i < index ? "bg-[#10231A]/45" : "bg-[#10231A]/15"
          }`}
        />
      ))}
    </div>
  );
}
