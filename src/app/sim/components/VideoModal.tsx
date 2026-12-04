"use client";

import { useRef, useState } from "react";
import { useSimDispatch, useSimState } from "../state/sim-context";
import { useSimLang } from "../state/use-sim-lang";
import { SIM_CONFIG } from "@/lib/sim/config";

export function VideoModal() {
  const { openVideoId } = useSimState();
  const dispatch = useSimDispatch();
  const { t } = useSimLang();
  const [broken, setBroken] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);

  if (!openVideoId) return null;

  const src = SIM_CONFIG.videos[openVideoId as keyof typeof SIM_CONFIG.videos];
  const close = () => {
    videoRef.current?.pause();
    dispatch({ type: "CLOSE_VIDEO" });
    setBroken(false);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-10" onClick={close}>
      <div
        className="relative aspect-video w-full max-w-5xl overflow-hidden rounded-2xl bg-black"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={close}
          className="absolute right-4 top-4 z-10 flex h-10 w-10 items-center justify-center rounded-full bg-black/60 text-[22px] text-white hover:bg-black/80"
        >
          ×
        </button>
        {!broken && src ? (
          <video
            ref={videoRef}
            src={src}
            controls
            autoPlay
            className="h-full w-full"
            onError={() => setBroken(true)}
          />
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center gap-4 text-white/70">
            <div className="flex h-20 w-20 items-center justify-center rounded-full border-2 border-white/40 text-[36px]">
              ▶
            </div>
            <p className="text-[22px]">{t.common.videoComingSoon}</p>
          </div>
        )}
      </div>
    </div>
  );
}
