"use client";

import { usePathname } from "next/navigation";

/** Page area. The CRM (funnel board, chats) gets the whole screen; every other section keeps the centred column. */
export function Main({ children }: { children: React.ReactNode }) {
  const wide = usePathname().startsWith("/dashboard/leads");
  return wide ? (
    <main className="flex h-[calc(100dvh-5.5rem)] min-h-0 w-full flex-col overflow-hidden md:h-screen">{children}</main>
  ) : (
    <main className="mx-auto w-full max-w-[1400px] flex-1 px-4 py-6 md:px-8 md:py-8">{children}</main>
  );
}
