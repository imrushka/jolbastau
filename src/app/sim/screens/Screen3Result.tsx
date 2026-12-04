"use client";

import { useSimDispatch, useSimState } from "../state/sim-context";
import { useSimLang } from "../state/use-sim-lang";
import { SIM_CONFIG } from "@/lib/sim/config";

export function Screen3Result() {
  const { exam } = useSimState();
  const dispatch = useSimDispatch();
  const { t } = useSimLang();
  const s = t.result;
  const passed = exam.errorCount <= SIM_CONFIG.exam.maxErrorsToPass;

  const setErrors = (n: number) => dispatch({ type: "SET_EXAM", result: { ...exam, errorCount: Math.max(0, n) } });
  const toggleExercise = (id: string) => {
    const has = exam.exerciseErrors.includes(id);
    dispatch({
      type: "SET_EXAM",
      result: { ...exam, exerciseErrors: has ? exam.exerciseErrors.filter((e) => e !== id) : [...exam.exerciseErrors, id] },
    });
  };

  return (
    <div className="flex h-full flex-col items-center px-16 pb-10 pt-28">
      <h1 className="text-[56px] font-bold">{s.title}</h1>

      <div className="mt-10 flex items-center gap-8">
        <p className="text-[26px] text-white/80">{s.errorsLabel}</p>
        <div className="flex items-center gap-6">
          <button
            type="button"
            onClick={() => setErrors(exam.errorCount - 1)}
            className="flex h-16 w-16 items-center justify-center rounded-full bg-white/10 text-[36px] hover:bg-white/20"
          >
            −
          </button>
          <span className="w-20 text-center text-[56px] font-bold">{exam.errorCount}</span>
          <button
            type="button"
            onClick={() => setErrors(exam.errorCount + 1)}
            className="flex h-16 w-16 items-center justify-center rounded-full bg-white/10 text-[36px] hover:bg-white/20"
          >
            +
          </button>
        </div>
      </div>

      <div className="mt-10 w-full max-w-3xl">
        <p className="text-center text-[22px] text-white/70">{s.whichExercises}</p>
        <div className="mt-4 flex flex-wrap justify-center gap-3">
          {SIM_CONFIG.exam.exerciseIds.map((id) => (
            <button
              key={id}
              type="button"
              onClick={() => toggleExercise(id)}
              className={`rounded-full border-2 px-6 py-3 text-[20px] font-medium ${
                exam.exerciseErrors.includes(id)
                  ? "border-[#e2574c] bg-[#e2574c]/20 text-[#ffb3ad]"
                  : "border-white/20 bg-white/5 text-white/80 hover:bg-white/10"
              }`}
            >
              {t.exercises[id as keyof typeof t.exercises]}
            </button>
          ))}
        </div>
      </div>

      <div className={`mt-12 rounded-2xl px-12 py-8 text-center ${passed ? "bg-[#7ED957]/15" : "bg-[#e2574c]/15"}`}>
        <p className={`text-[40px] font-bold ${passed ? "text-[#7ED957]" : "text-[#ff8a80]"}`}>
          {passed ? `${s.passed} ✅` : `${s.failed} ❌`}
        </p>
      </div>

      <p className="mx-auto mt-8 max-w-2xl text-center text-[22px] text-white/70">{s.footer}</p>

      <button
        type="button"
        onClick={() => dispatch({ type: "GO_TO_SCREEN", screen: "journeyFull" })}
        className="mt-auto rounded-2xl bg-[#7ED957] px-12 py-6 text-[28px] font-bold text-[#0B3D1F] hover:bg-[#8fe66b]"
      >
        {s.next}
      </button>
    </div>
  );
}
