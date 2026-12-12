import { TRIAL_STATE_LABEL, type TrialState } from "@/lib/lms/trial-rules";

const TONE: Record<TrialState, string> = {
  UPCOMING: "bg-violet-100 text-violet-800",
  NOW: "bg-sky-100 text-sky-800",
  AWAITING: "bg-amber-100 text-amber-800",
  DONE: "bg-emerald-100 text-emerald-800",
  NO_SHOW: "bg-red-100 text-red-700",
  CANCELLED: "bg-gray-200 text-gray-700",
};

/** The status of a trial as a small patch; the same in the list, on the deal card and in the chat. */
export function TrialPatch({ state, reschedules = 0, small = false }: { state: TrialState; reschedules?: number; small?: boolean }) {
  const size = small ? "px-1.5 text-[10px] leading-4" : "px-2 py-0.5 text-xs";
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <span className={`inline-flex items-center rounded-full font-semibold ${size} ${TONE[state]}`}>{TRIAL_STATE_LABEL[state]}</span>
      {reschedules > 0 && (
        <span className={`inline-flex items-center rounded-full bg-orange-100 font-semibold text-orange-800 ${size}`} title={`Этот пробный переносили: ${reschedules} раз(а)`}>
          перенос ×{reschedules}
        </span>
      )}
    </span>
  );
}
