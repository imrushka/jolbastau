"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "framer-motion";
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

  useEffect(() => {
    try {
      const saved = localStorage.getItem("sim_lang");
      if (saved === "ru" || saved === "kk") setLang(saved);
    } catch {
      // storage unavailable — default language stands.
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
  }, [goRelative, dispatch, state.openVideoId, state.resetConfirmOpen]);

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
    <div className="fixed inset-0 z-0 flex h-screen w-screen flex-col overflow-hidden bg-white text-[#10231A]">
      <div
        className="pointer-events-none fixed inset-0 z-0 opacity-70"
        style={{
          background:
            "radial-gradient(60% 50% at 15% 0%, rgba(79,203,115,0.07), transparent), radial-gradient(50% 40% at 100% 100%, rgba(240,180,41,0.05), transparent)",
        }}
      />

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
        <img src="/logo.png" alt="" width={34} height={34} className="rounded-lg" />
        <span className="text-[17px] font-bold tracking-wide text-[#10231A]">{t.common.companyName}</span>
        {pressing && <span className="sim-progress-ring" aria-hidden />}
      </button>

      {/* Relative (not absolute) positioning here would let the entering/exiting screens stack
          and shove each other during the crossfade; pinning both to this box keeps the morph
          between the journey timeline and the calculator timeline clean. mode="sync" (the
          AnimatePresence default — left unset) is required too: mode="wait" fully unmounts the
          old screen before the new one mounts, so there's never a frame where the two
          layoutId-matched timeline points coexist for framer-motion to animate between. */}
      <div className="relative z-10 flex-1 overflow-hidden">
        <AnimatePresence>
          <motion.div
            key={state.screen}
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -14 }}
            transition={{ duration: 0.28, ease: "easeOut" }}
            className="absolute inset-0 h-full"
          >
            {children}
          </motion.div>
        </AnimatePresence>
      </div>

      <VideoModal />
      <ResetConfirm />
    </div>
  );
}
