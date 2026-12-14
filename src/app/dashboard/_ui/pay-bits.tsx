import { fmtMoney } from "@/lib/lms/time";
import { fmtPct, type PaySlice } from "@/lib/lms/pay";

const dayFmt = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "short", timeZone: "UTC" });
/** "2026-12-14" → "14 дек" */
export const fmtDay = (day: string) => dayFmt.format(new Date(`${day}T12:00:00Z`)).replace(".", "");
/** "7–13 дек", or "30 нояб – 6 дек" across two months. */
export const fmtSpan = (from: string, to: string) => (from.slice(0, 7) === to.slice(0, 7) ? `${Number(from.slice(8))}–${fmtDay(to)}` : `${fmtDay(from)} – ${fmtDay(to)}`);

export function PlanBar({ value, plan, small = false }: { value: number; plan: number; small?: boolean }) {
  const share = plan > 0 ? Math.max(0, Math.min(100, (value / plan) * 100)) : 0;
  return (
    <div className={`w-full overflow-hidden rounded-full bg-gray-100 ${small ? "h-1.5" : "h-2.5"}`} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(share)}>
      <div className={`h-full rounded-full ${plan > 0 && value >= plan ? "bg-emerald-500" : "bg-gray-900"}`} style={{ width: `${share}%` }} />
    </div>
  );
}

/** What reaching a plan gives, in words: «бонус 20 000 ₸», «8% вместо 6% со всех продаж месяца». */
export function planReward(s: PaySlice, raise?: { bp: number; baseBp: number }): string {
  return [
    raise && raise.bp > 0 ? `${fmtPct(raise.bp)}% вместо ${fmtPct(raise.baseBp)}% со всех продаж месяца` : "",
    s.bonusSize > 0 ? `бонус ${fmtMoney(s.bonusSize)}` : "",
  ].filter(Boolean).join(" и ");
}

/**
 * A plan of a week or a month: how much is collected and what reaching it gives.
 * A month's plan can raise the share of sales; `raise.size` is what that adds on the money already in.
 */
export function PlanCard({ title, period, s, raise, empty = "План не задан" }: {
  title: string; period: string; s: PaySlice;
  raise?: { bp: number; baseBp: number; size: number };
  empty?: string;
}) {
  const left = s.plan - s.sales;
  const reward = planReward(s, raise);
  const extra = raise && raise.bp > 0 && raise.size > 0 ? raise.size : 0;
  return (
    <div className="rounded-2xl border border-gray-200 bg-white p-5">
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-xs font-medium uppercase tracking-wide text-gray-500">{title}</p>
        <p className="text-xs text-gray-500">{period}</p>
      </div>
      <p className="mt-2 text-2xl font-semibold text-gray-900">
        {fmtMoney(s.sales)}
        {s.plan > 0 && <span className="text-base font-normal text-gray-400"> из {fmtMoney(s.plan)}</span>}
      </p>
      {s.plan > 0 ? (
        <>
          <div className="mt-3"><PlanBar value={s.sales} plan={s.plan} /></div>
          <p className={`mt-2 text-sm ${s.reached ? "font-medium text-emerald-700" : "text-gray-600"}`}>
            {s.reached
              ? `План выполнен${reward ? ` — ${reward}` : ""}`
              : s.open
                ? `До плана ${fmtMoney(left)}${reward ? ` · за план: ${reward}` : ""}`
                : `План не выполнен: не хватило ${fmtMoney(left)}`}
          </p>
          {extra > 0 && (s.reached || s.open) && (
            <p className="mt-1 text-sm text-gray-500">
              {s.reached ? `Доплата за план: +${fmtMoney(extra)}` : `На сегодня это было бы +${fmtMoney(extra)} к уже сделанным продажам`}
            </p>
          )}
        </>
      ) : (
        <p className="mt-2 text-sm text-gray-400">{empty}</p>
      )}
    </div>
  );
}
