"use client";

import { useSimDispatch, useSimState } from "./sim-context";
import { ru } from "@/lib/sim/locales/ru";
import { kk } from "@/lib/sim/locales/kk";
import type { Lang } from "@/lib/sim/types";

const DICTS = { ru, kk };

export function useSimLang() {
  const { lang } = useSimState();
  const dispatch = useSimDispatch();

  const setLang = (next: Lang) => {
    dispatch({ type: "SET_LANG", lang: next });
    try {
      localStorage.setItem("sim_lang", next);
    } catch {
      // localStorage unavailable (private mode, blocked storage) — language just won't persist.
    }
  };

  return { lang, t: DICTS[lang], setLang };
}
