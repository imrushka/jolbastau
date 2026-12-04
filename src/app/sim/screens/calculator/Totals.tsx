"use client";

import { useSimState } from "../../state/sim-context";
import { useSimLang } from "../../state/use-sim-lang";
import { SIM_CONFIG } from "@/lib/sim/config";
import type { PriceResult } from "@/lib/sim/types";

export function Totals({ result }: { result: PriceResult }) {
  const { answers, cart } = useSimState();
  const { t } = useSimLang();
  const s = t.calculator.totals;
  const currency = SIM_CONFIG.currency;
  const hasCertificate = answers.have.certificate || answers.have.theoryPassed;
  const months = hasCertificate ? SIM_CONFIG.timeline.withCertificateMonths : SIM_CONFIG.timeline.fromScratchMonths;

  return (
    <div className="flex h-full flex-col justify-between">
      <h2 className="text-[20px] font-semibold text-white/80">{s.title}</h2>

      <div className="mt-2">
        {cart.payToday ? (
          <>
            <p className="text-[22px] text-white/40 line-through">
              {result.total.toLocaleString("ru-RU")} {currency}
            </p>
            <p className="text-[44px] font-bold text-[#7ED957]">
              {result.totalWithDiscount.toLocaleString("ru-RU")} {currency}
            </p>
            <p className="mt-1 inline-block rounded-full bg-[#7ED957]/15 px-3 py-1 text-[13px] text-[#c8f5ab]">
              {s.discountBadge}
            </p>
          </>
        ) : (
          <p className="text-[44px] font-bold">
            {result.total.toLocaleString("ru-RU")} {currency}
          </p>
        )}
      </div>

      <div className="mt-4 space-y-1 text-[16px] text-white/70">
        <p>
          {s.timeToLicense}:{" "}
          <span className="font-semibold text-white">
            {hasCertificate ? s.withCertificate.replace("{n}", String(months)) : s.fromScratch.replace("{n}", String(months))}
          </span>
        </p>
        <p>
          {s.kaspi.replace("{amount}", result.kaspiMonthly.toLocaleString("ru-RU"))}
          <span className="ml-1 text-[13px] text-white/40">({s.kaspiNote})</span>
        </p>
      </div>

      <p className="mt-4 text-[14px] text-white/50">{s.allIncluded}</p>
    </div>
  );
}
