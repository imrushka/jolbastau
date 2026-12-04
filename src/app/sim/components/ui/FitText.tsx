"use client";

import type { CSSProperties, ReactNode } from "react";

interface FitTextProps {
  children: ReactNode;
  min: number;
  max: number;
  className?: string;
}

/**
 * Shrinks text between `min`/`max` px using viewport-relative clamp() so long
 * Kazakh labels don't overflow fixed-size cards at 1920x1080.
 */
export function FitText({ children, min, max, className = "" }: FitTextProps) {
  const style: CSSProperties = { fontSize: `clamp(${min}px, ${max / 19.2}vw, ${max}px)` };
  return (
    <span className={className} style={style}>
      {children}
    </span>
  );
}
