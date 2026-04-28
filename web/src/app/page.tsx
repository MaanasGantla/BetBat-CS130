import Link from "next/link";

export default function LandingPage() {
  return (
    <main className="mx-auto flex min-h-screen max-w-5xl flex-col justify-center px-6 py-12">
      <h1 className="text-4xl font-extrabold tracking-tight">BetBat</h1>
      <p className="mt-3 max-w-2xl text-zinc-700">
        Social prediction markets for friend groups.
      </p>

      <div className="mt-8 flex gap-3">
        <Link
          href="/auth"
          className="rounded-lg bg-zinc-900 px-4 py-2 text-sm font-semibold text-white"
        >
          Sign in (stub)
        </Link>
        <Link
          href="/app"
          className="rounded-lg border border-zinc-300 bg-white px-4 py-2 text-sm font-semibold"
        >
          Continue to dashboard
        </Link>
      </div>
    </main>
  );
}