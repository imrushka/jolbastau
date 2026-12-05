"use client";

import { useSimDispatch, useSimState } from "../state/sim-context";
import { useSimLang } from "../state/use-sim-lang";

export function ResetConfirm() {
  const { resetConfirmOpen } = useSimState();
  const dispatch = useSimDispatch();
  const { t } = useSimLang();

  if (!resetConfirmOpen) return null;

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-10">
      <div className="w-full max-w-lg rounded-2xl border border-black/10 bg-white p-10 text-center text-[#10231A] shadow-2xl">
        <h2 className="text-[32px] font-bold">{t.reset.title}</h2>
        <p className="mt-4 text-[20px] text-[#10231A]/70">{t.reset.body}</p>
        <div className="mt-8 flex justify-center gap-4">
          <button
            type="button"
            onClick={() => dispatch({ type: "CANCEL_RESET" })}
            className="rounded-xl border-2 border-black/15 px-8 py-4 text-[20px] font-semibold hover:bg-black/5"
          >
            {t.reset.cancel}
          </button>
          <button
            type="button"
            onClick={() => dispatch({ type: "RESET_ALL" })}
            className="rounded-xl border-2 border-[#4FCB73] bg-[#4FCB73] px-8 py-4 text-[20px] font-semibold text-[#0B3D1F] hover:bg-[#6fdb8f]"
          >
            {t.reset.confirm}
          </button>
        </div>
      </div>
    </div>
  );
}
