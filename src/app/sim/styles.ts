/**
 * Shared design tokens for /sim — the single place that defines type scale,
 * spacing and the premium dark-glass palette. Reuse these instead of ad hoc
 * text-[Npx]/p-[N] values so every screen stays visually consistent.
 */

export const palette = {
  bg: "#0A0D0C",
  bgSoft: "#0F1411",
  accent: "#7ED957",
  accentSoft: "rgba(126, 217, 87, 0.14)",
  gold: "#E8B84B",
  goldSoft: "rgba(232, 184, 75, 0.14)",
  danger: "#E2574C",
};

export const text = {
  display: "text-[52px] font-bold tracking-tight leading-[1.05]",
  h1: "text-[40px] font-bold tracking-tight leading-[1.1]",
  h2: "text-[24px] font-semibold tracking-tight",
  h3: "text-[19px] font-semibold",
  body: "text-[17px] leading-relaxed text-white/75",
  label: "text-[12px] font-semibold uppercase tracking-[0.12em] text-white/40",
  price: "text-[32px] font-bold tracking-tight",
};

export const layout = {
  page: "px-16 pt-24 pb-8",
  card: "rounded-[24px] border border-white/[0.08] bg-white/[0.035]",
  cardPad: "p-7",
};

/** Tailwind-class strings for the glass card + glow utilities defined in sim.css. */
export const fx = {
  glass: "sim-glass",
  glow: "sim-glow",
  glowGold: "sim-glow-gold",
  rise: "sim-rise",
};
