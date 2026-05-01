"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "../../lib/AuthContext";

export default function AuthPage() {
  const { user, loading, signInWithGoogle } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (!loading && user) router.replace("/app");
  }, [user, loading, router]);

  async function handleGoogleSignIn() {
    await signInWithGoogle();
    router.replace("/app");
  }

  if (loading) {
    return (
      <main className="flex min-h-screen items-center justify-center">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-zinc-200 border-t-zinc-900" />
      </main>
    );
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-lg flex-col justify-center px-6 py-12">
      <h1 className="text-2xl font-extrabold">Sign in to BetBat</h1>
      <p className="mt-2 text-sm text-zinc-700">
        Social prediction markets for friend groups
      </p>

      <div className="mt-6 rounded-xl border border-zinc-200 bg-white p-5">
        <button
          onClick={handleGoogleSignIn}
          className="w-full rounded-lg bg-zinc-900 px-4 py-2 text-sm font-semibold text-white hover:bg-zinc-700"
        >
          Continue with Google
        </button>
      </div>
    </main>
  );
}
