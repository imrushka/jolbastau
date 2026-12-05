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
        className="flex h-6 w-6 items-center justify-center rounded-full border border-black/30 text-[14px] text-[#10231A]/70 hover:bg-black/5"
      >
        i
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
          <div className="absolute left-1/2 top-full z-50 mt-2 w-80 -translate-x-1/2 rounded-xl border border-black/10 bg-white p-4 text-[16px] leading-snug text-[#10231A] shadow-xl">
            {children}
          </div>
        </>
      )}
    </span>
  );
}
