/**
 * Shared design tokens for /sim — the single place that defines type scale,
 * spacing and the bright, high-contrast palette (built for an LCD kiosk display).
 * Reuse these instead of ad hoc text-[Npx]/p-[N] values so every screen stays
 * visually consistent.
 */

export const palette = {
  bg: "#FFFFFF",
  bgSoft: "#F6F8F7",
  ink: "#10231A",
  // Deep green — used for TEXT/icons directly on the white background (readable contrast).
  accent: "#1C8A42",
  // Vivid green — used for solid fills/badges paired with dark text, borders and glow.
  accentFill: "#4FCB73",
  accentSoft: "rgba(79, 203, 115, 0.12)",
  // Deep gold — used for TEXT (savings/discount copy) on white.
  gold: "#A9700F",
  // Vivid gold — used for solid fills/badges.
  goldFill: "#F0B429",
  goldSoft: "rgba(240, 180, 41, 0.14)",
  danger: "#D13438",
};

export const text = {
  display: "text-[52px] font-bold tracking-tight leading-[1.05] text-[#10231A]",
  h1: "text-[40px] font-bold tracking-tight leading-[1.1] text-[#10231A]",
  h2: "text-[24px] font-semibold tracking-tight text-[#10231A]",
  h3: "text-[19px] font-semibold text-[#10231A]",
  body: "text-[17px] leading-relaxed text-[#10231A]/75",
  label: "text-[12px] font-semibold uppercase tracking-[0.12em] text-[#10231A]/40",
  price: "text-[32px] font-bold tracking-tight",
};

export const layout = {
  page: "px-16 pt-24 pb-8",
  card: "rounded-[24px] border border-black/[0.08] bg-white",
  cardPad: "p-7",
};

/** Tailwind-class strings for the glass card + glow utilities defined in sim.css. */
export const fx = {
  glass: "sim-glass",
  glow: "sim-glow",
  glowGold: "sim-glow-gold",
  rise: "sim-rise",
};
