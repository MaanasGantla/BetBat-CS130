"use client";

import { type ReactNode, useEffect } from "react";
import { useRouter } from "next/navigation";
import { AppNav } from "../../components/AppNav";
import { useAuth } from "../../lib/AuthContext";
import { useUserBalance } from "../../lib/useUserBalance";

function AppShell({ children }: { children: ReactNode }) {
  const { user, loading, logout } = useAuth();
  const router = useRouter();
  const balance = useUserBalance(user?.uid);

  useEffect(() => {
    if (!loading && !user) router.replace("/auth");
  }, [user, loading, router]);

  if (loading || !user) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-zinc-950">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-zinc-700 border-t-violet-500" />
      </div>
    );
  }

  async function handleLogout() {
    await logout();
    router.replace("/");
  }

  return (
    <div className="min-h-screen bg-zinc-950">
      <header className="border-b border-zinc-800 bg-zinc-900">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-violet-600 text-lg">🦇</div>
            <div>
              <div className="text-sm font-extrabold leading-4 text-white">BetBat</div>
              <div className="text-xs text-zinc-500">Group dashboard</div>
            </div>
          </div>

          <div className="flex items-center gap-3">
            {balance !== null && (
              <div className="rounded-full border border-violet-800 bg-violet-950 px-3 py-1 text-xs font-bold text-violet-400">
                ✦ {balance.toLocaleString()}
              </div>
            )}
            {user.photoURL ? (
              <img
                src={user.photoURL}
                alt={user.displayName ?? "User"}
                className="h-8 w-8 rounded-full"
                referrerPolicy="no-referrer"
              />
            ) : (
              <div className="flex h-8 w-8 items-center justify-center rounded-full bg-violet-700 text-xs font-bold text-white">
                {(user.displayName ?? "?")[0].toUpperCase()}
              </div>
            )}
            <span className="hidden text-sm font-semibold text-zinc-300 sm:block">
              {user.displayName}
            </span>
            <button
              onClick={handleLogout}
              className="rounded-lg border border-zinc-700 bg-zinc-800 px-3 py-1.5 text-sm font-semibold text-zinc-300 hover:bg-zinc-700 hover:text-white"
            >
              Sign out
            </button>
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

export default function AppLayout({ children }: { children: ReactNode }) {
  return <AppShell>{children}</AppShell>;
}
