"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useSimDispatch, useSimState } from "../state/sim-context";
import { useSimLang } from "../state/use-sim-lang";
import { SCREEN_ORDER } from "@/lib/sim/screens";
import { LanguageSwitch } from "./LanguageSwitch";
import { ProgressDots } from "./ProgressDots";
import { VideoModal } from "./VideoModal";
import { ResetConfirm } from "./ResetConfirm";

const LONG_PRESS_MS = 2000;

export function SimShell({ children }: { children: ReactNode }) {
  const state = useSimState();
  const dispatch = useSimDispatch();
  const { setLang, t } = useSimLang();
  const [pressing, setPressing] = useState(false);
  const pressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Hydration-safe: load the persisted language only after mount, never during render.
  useEffect(() => {
    try {
      const saved = localStorage.getItem("sim_lang");
      if (saved === "ru" || saved === "kk") setLang(saved);
    } catch {
      // ignore — storage unavailable, default language stands.
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const goRelative = useCallback(
    (delta: 1 | -1) => {
      const index = SCREEN_ORDER.indexOf(state.screen);
      const next = SCREEN_ORDER[index + delta];
      if (next) dispatch({ type: "GO_TO_SCREEN", screen: next });
    },
    [state.screen, dispatch],
  );

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "ArrowRight") goRelative(1);
      else if (e.key === "ArrowLeft") goRelative(-1);
      else if (e.key === "Escape") {
        if (state.openVideoId) dispatch({ type: "CLOSE_VIDEO" });
        else if (state.resetConfirmOpen) dispatch({ type: "CANCEL_RESET" });
        else if (state.openPopoverId) dispatch({ type: "CLOSE_POPOVER" });
        else window.close();
      } else if (e.key === "f" || e.key === "F") {
        if (!document.fullscreenElement) document.documentElement.requestFullscreen?.();
        else document.exitFullscreen?.();
      } else if (e.key === "r" || e.key === "R") {
        dispatch({ type: "REQUEST_RESET" });
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [goRelative, dispatch, state.openVideoId, state.resetConfirmOpen, state.openPopoverId]);

  const startPress = () => {
    setPressing(true);
    pressTimer.current = setTimeout(() => {
      setPressing(false);
      dispatch({ type: "REQUEST_RESET" });
    }, LONG_PRESS_MS);
  };
  const cancelPress = () => {
    setPressing(false);
    if (pressTimer.current) clearTimeout(pressTimer.current);
  };

  return (
    <div className="fixed inset-0 z-0 flex h-screen w-screen flex-col overflow-hidden bg-[#0B3D1F] text-white">
      <LanguageSwitch />
      <ProgressDots />

      <button
        type="button"
        onPointerDown={startPress}
        onPointerUp={cancelPress}
        onPointerLeave={cancelPress}
        className="sim-logo fixed left-6 top-6 z-30 flex items-center gap-3"
        aria-label="reset"
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/logo.png" alt="" width={36} height={36} className="rounded-md" />
        <span className="text-[20px] font-bold tracking-wide">{t.common.companyName}</span>
        {pressing && <span className="sim-progress-ring" aria-hidden />}
      </button>

      <div className="flex-1 overflow-hidden">{children}</div>

      <VideoModal />
      <ResetConfirm />
    </div>
  );
}
