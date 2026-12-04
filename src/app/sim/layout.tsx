import type { Metadata } from "next";
import { Inter } from "next/font/google";
import "./sim.css";
import { SimStateProvider } from "./state/sim-context";

const inter = Inter({
  subsets: ["latin", "cyrillic", "cyrillic-ext"],
  variable: "--font-sim",
});

export const metadata: Metadata = {
  title: "Jol Bastau — Пробный урок",
  robots: { index: false, follow: false },
};

export default function SimLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className={inter.variable} style={{ fontFamily: "var(--font-sim), system-ui, sans-serif" }}>
      <SimStateProvider>{children}</SimStateProvider>
    </div>
  );
}
