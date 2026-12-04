"use client";

import type { ButtonHTMLAttributes } from "react";

interface BigButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  active?: boolean;
  variant?: "default" | "accent";
  size?: "lg" | "md";
}

export function BigButton({
  active,
  variant = "default",
  size = "lg",
  className = "",
  children,
  ...rest
}: BigButtonProps) {
  const base =
    size === "lg"
      ? "rounded-2xl px-8 py-6 text-[28px] font-semibold leading-tight transition-colors duration-200 border-2 cursor-pointer select-none"
      : "rounded-xl px-5 py-4 text-[20px] font-semibold leading-tight transition-colors duration-200 border-2 cursor-pointer select-none";
  const palette =
    variant === "accent"
      ? "bg-[#7ED957] text-[#0B3D1F] border-[#7ED957] hover:bg-[#8fe66b]"
      : active
        ? "bg-[#7ED957] text-[#0B3D1F] border-[#7ED957]"
        : "bg-white/10 text-white border-white/20 hover:bg-white/20";

  return (
    <button type="button" className={`${base} ${palette} ${className}`} {...rest}>
      {children}
    </button>
  );
}
