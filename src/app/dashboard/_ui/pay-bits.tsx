import { fmtMoney } from "@/lib/lms/time";
import type { PaySlice } from "@/lib/lms/pay";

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

/** A plan of a week or a month: how much is collected, how far the bonus is. */
export function PlanCard({ title, period, s }: { title: string; period: string; s: PaySlice }) {
  const left = s.plan - s.sales;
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
              ? `План выполнен${s.bonusSize > 0 ? ` — бонус ${fmtMoney(s.bonusSize)}` : ""}`
              : s.open
                ? `До плана ${fmtMoney(left)}${s.bonusSize > 0 ? ` · бонус ${fmtMoney(s.bonusSize)}` : ""}`
                : `План не выполнен: не хватило ${fmtMoney(left)}`}
          </p>
        </>
      ) : (
        <p className="mt-2 text-sm text-gray-400">План не задан</p>
      )}
    </div>
  );
}
