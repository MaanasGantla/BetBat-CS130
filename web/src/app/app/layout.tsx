import type { ReactNode } from "react";
import Link from "next/link";
import { AppNav } from "../../components/AppNav";

export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-screen bg-zinc-50">
      <header className="border-b border-zinc-200 bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="h-9 w-9 rounded-lg bg-zinc-900" />
            <div>
              <div className="text-sm font-extrabold leading-4">BetBat</div>
              <div className="text-xs text-zinc-600">Group dashboard</div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Link
              href="/app/stats"
              className="rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-sm font-semibold"
            >
              Stats
            </Link>
            <Link
              href="/"
              className="rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-sm font-semibold"
            >
              Exit
            </Link>
          </div>
        </div>
        <div className="mx-auto max-w-6xl px-6 pb-3">
          <AppNav />
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-6 py-6">{children}</main>
    </div>
  );
}