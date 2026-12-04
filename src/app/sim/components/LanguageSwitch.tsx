"use client";

import { useSimLang } from "../state/use-sim-lang";

export function LanguageSwitch() {
  const { lang, t, setLang } = useSimLang();

  return (
    <div className="fixed right-6 top-6 z-30 flex overflow-hidden rounded-full border border-white/25 text-[18px] font-semibold">
      <button
        type="button"
        onClick={() => setLang("ru")}
        className={`px-4 py-2 ${lang === "ru" ? "bg-[#7ED957] text-[#0B3D1F]" : "text-white/70 hover:text-white"}`}
      >
        {t.common.langRu}
      </button>
      <button
        type="button"
        onClick={() => setLang("kk")}
        className={`px-4 py-2 ${lang === "kk" ? "bg-[#7ED957] text-[#0B3D1F]" : "text-white/70 hover:text-white"}`}
      >
        {t.common.langKk}
      </button>
    </div>
  );
}
