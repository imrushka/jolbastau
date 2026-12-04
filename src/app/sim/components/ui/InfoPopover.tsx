"use client";

import { useState, type ReactNode } from "react";

export function InfoPopover({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);

  return (
    <span className="relative inline-flex">
      <button
        type="button"
        aria-label="info"
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        className="flex h-6 w-6 items-center justify-center rounded-full border border-white/40 text-[14px] text-white/80 hover:bg-white/10"
      >
        i
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
          <div className="absolute left-1/2 top-full z-50 mt-2 w-80 -translate-x-1/2 rounded-xl border border-white/15 bg-[#0f2e1c] p-4 text-[16px] leading-snug text-white shadow-xl">
            {children}
          </div>
        </>
      )}
    </span>
  );
}
