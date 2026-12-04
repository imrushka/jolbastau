"use client";

import { useSimDispatch, useSimState } from "../state/sim-context";
import { useSimLang } from "../state/use-sim-lang";

export function ResetConfirm() {
  const { resetConfirmOpen } = useSimState();
  const dispatch = useSimDispatch();
  const { t } = useSimLang();

  if (!resetConfirmOpen) return null;

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/80 p-10">
      <div className="w-full max-w-lg rounded-2xl border border-white/15 bg-[#0f2e1c] p-10 text-center text-white">
        <h2 className="text-[32px] font-bold">{t.reset.title}</h2>
        <p className="mt-4 text-[20px] text-white/80">{t.reset.body}</p>
        <div className="mt-8 flex justify-center gap-4">
          <button
            type="button"
            onClick={() => dispatch({ type: "CANCEL_RESET" })}
            className="rounded-xl border-2 border-white/25 px-8 py-4 text-[20px] font-semibold hover:bg-white/10"
          >
            {t.reset.cancel}
          </button>
          <button
            type="button"
            onClick={() => dispatch({ type: "RESET_ALL" })}
            className="rounded-xl border-2 border-[#7ED957] bg-[#7ED957] px-8 py-4 text-[20px] font-semibold text-[#0B3D1F] hover:bg-[#8fe66b]"
          >
            {t.reset.confirm}
          </button>
        </div>
      </div>
    </div>
  );
}
