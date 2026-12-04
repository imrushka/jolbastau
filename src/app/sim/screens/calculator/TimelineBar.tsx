"use client";

import { useSimDispatch, useSimState } from "../../state/sim-context";
import { useSimLang } from "../../state/use-sim-lang";
import { SIM_CONFIG } from "@/lib/sim/config";
import { lessonsPerWeek } from "@/lib/sim/pricing";
import type { PriceResult } from "@/lib/sim/types";

export function TimelineBar({ result }: { result: PriceResult }) {
  const { answers, cart } = useSimState();
  const dispatch = useSimDispatch();
  const { t } = useSimLang();
  const s = t.calculator.timeline;
  const hasCertificate = answers.have.certificate || answers.have.theoryPassed;

  const openVideo = (id: string) => dispatch({ type: "OPEN_VIDEO", id });
  const { perWeek, everyNWeeks } = lessonsPerWeek(result.actualHours, hasCertificate, SIM_CONFIG);

  return (
    <div className="rounded-2xl bg-white/5 px-10 py-5">
      <div className="flex items-center justify-between text-[16px]">
        {!hasCertificate && (
          <TimelinePoint label={s.month1} onClick={() => openVideo("certificate")} />
        )}
        <TimelinePoint
          label={`🎓 ${s.certificate}`}
          dim={hasCertificate}
          onClick={() => openVideo("certificate")}
        />
        <Dashed label={s.queueRange} />
        <TimelinePoint label={`📝 ${s.theoryExam}`} onClick={() => openVideo("theoryExam")} />
        <Dashed />
        <TimelinePoint label={`🚗 ${s.practiceExam}`} onClick={() => openVideo("practiceExam")} />
      </div>

      <div className="mt-4">
        {result.actualHours > 0 || cart.hours > 0 ? (
          <>
            <div className="h-3 w-full rounded-full bg-[#7ED957]/70" />
            <p className="mt-2 text-center text-[16px] text-white/70">
              {perWeek > 0
                ? s.perWeek(perWeek)
                : everyNWeeks
                  ? s.everyNWeeks(everyNWeeks)
                  : ""}
            </p>
          </>
        ) : (
          <>
            <div className="h-3 w-full rounded-full bg-white/10" />
            <p className="mt-2 text-center text-[16px] text-white/40">{s.noHours}</p>
          </>
        )}
      </div>
    </div>
  );
}

function TimelinePoint({ label, dim, onClick }: { label: string; dim?: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex flex-col items-center gap-1 ${dim ? "opacity-50" : ""} hover:opacity-80`}
    >
      <span className="whitespace-nowrap font-medium text-white">{label}</span>
    </button>
  );
}

function Dashed({ label }: { label?: string }) {
  return (
    <div className="flex flex-1 flex-col items-center gap-1 px-2">
      <div className="sim-dashed-line h-0.5 w-full" />
      {label && <span className="text-[13px] text-white/50">{label}</span>}
    </div>
  );
}
