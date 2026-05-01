"use client";

import { type ReactNode, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { onSnapshot, doc } from "firebase/firestore";
import { AppNav } from "../../components/AppNav";
import { useAuth } from "../../lib/AuthContext";
import { db } from "../../lib/firebase";

function AppShell({ children }: { children: ReactNode }) {
  const { user, loading, logout } = useAuth();
  const router = useRouter();
  const [balance, setBalance] = useState<number | null>(null);

  useEffect(() => {
    if (!loading && !user) router.replace("/auth");
  }, [user, loading, router]);

  useEffect(() => {
    if (!user) return;
    const unsub = onSnapshot(doc(db, "users", user.uid), (snap) => {
      if (snap.exists()) setBalance(snap.data().balance as number);
    });
    return unsub;
  }, [user]);

  if (loading || !user) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-zinc-200 border-t-zinc-900" />
      </div>
    );
  }

  async function handleLogout() {
    await logout();
    router.replace("/");
  }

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

          <div className="flex items-center gap-3">
            {balance !== null && (
              <div className="rounded-full bg-zinc-100 px-3 py-1 text-xs font-bold text-zinc-800">
                {balance.toLocaleString()} coins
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
              <div className="flex h-8 w-8 items-center justify-center rounded-full bg-zinc-300 text-xs font-bold text-zinc-700">
                {(user.displayName ?? "?")[0].toUpperCase()}
              </div>
            )}
            <span className="hidden text-sm font-semibold text-zinc-700 sm:block">
              {user.displayName}
            </span>
            <button
              onClick={handleLogout}
              className="rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-sm font-semibold hover:bg-zinc-50"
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
