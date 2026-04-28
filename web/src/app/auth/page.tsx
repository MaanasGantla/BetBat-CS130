import Link from "next/link";

export default function AuthPage() {
  return (
    <main className="mx-auto flex min-h-screen max-w-lg flex-col justify-center px-6 py-12">
      <h1 className="text-2xl font-extrabold">Sign in</h1>
      <p className="mt-2 text-sm text-zinc-700">firebase auth coming soon</p>

      <div className="mt-6 space-y-3 rounded-xl border border-zinc-200 bg-white p-5">
        <button
          className="w-full rounded-lg bg-zinc-900 px-4 py-2 text-sm font-semibold text-white"
          disabled
        >
          Continue with Google
        </button>
        <button
          className="w-full rounded-lg border border-zinc-300 bg-white px-4 py-2 text-sm font-semibold"
          disabled
        >
          Continue with Email
        </button>

        <div className="pt-2 text-sm">
          <Link href="/app" className="font-semibold underline">
            Skip → dashboard
          </Link>
        </div>
      </div>
    </main>
  );
}
