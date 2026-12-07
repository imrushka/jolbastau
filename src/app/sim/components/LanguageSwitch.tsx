"use client";

import { useSimLang } from "../state/use-sim-lang";

export function LanguageSwitch() {
  const { lang, t, setLang } = useSimLang();

  return (
    <div className="absolute right-6 top-6 z-30 flex overflow-hidden rounded-full border border-black/15 text-[18px] font-semibold">
      <button
        type="button"
        onClick={() => setLang("ru")}
        className={`px-4 py-2 ${lang === "ru" ? "bg-[#4FCB73] text-[#0B3D1F]" : "text-[#10231A]/55 hover:text-[#10231A]"}`}
      >
        {t.common.langRu}
      </button>
      <button
        type="button"
        onClick={() => setLang("kk")}
        className={`px-4 py-2 ${lang === "kk" ? "bg-[#4FCB73] text-[#0B3D1F]" : "text-[#10231A]/55 hover:text-[#10231A]"}`}
      >
        {t.common.langKk}
      </button>
    </div>
  );
}
