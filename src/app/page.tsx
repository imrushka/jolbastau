import Link from "next/link";
import { SiteHeader } from "@/components/site-header";
import { SiteFooter } from "@/components/site-footer";

export default function Home() {
  return (
    <div className="flex min-h-screen flex-col">
      <SiteHeader />
      <main className="flex flex-1 flex-col items-center justify-center gap-8">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/logo.png" alt="Jolbastau" width={220} height={220} />
        <Link
          href="/sim"
          className="rounded-full bg-gray-900 px-8 py-4 text-lg font-semibold text-white transition-colors hover:bg-gray-700"
        >
          Записаться на пробный урок
        </Link>
      </main>
      <SiteFooter />
    </div>
  );
}
