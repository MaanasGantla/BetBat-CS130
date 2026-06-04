"use client";

import { useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useAuth } from "@/lib/AuthContext";

type StructuredBet = {
  title: string;
  winCondition: string;
  loseCondition: string;
};

type AiStructureError = "unavailable" | "limit" | null;

// Default deadline = 7 days from now, formatted for <input type="datetime-local">.
function defaultDeadlineLocal(): string {
  const d = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
  const pad = (n: number) => n.toString().padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export default function NewBetPage() {
  const params = useParams<{ id: string }>();
  const groupId = params.id;
  const router = useRouter();
  const { user } = useAuth();

  const [step, setStep] = useState<"input" | "loading" | "preview">("input");
  const [description, setDescription] = useState("");
  const [bet, setBet] = useState<StructuredBet>({ title: "", winCondition: "", loseCondition: "" });
  const [deadlineLocal, setDeadlineLocal] = useState<string>(defaultDeadlineLocal());
  const [wager, setWager] = useState("50");
  const [creatorOutcome, setCreatorOutcome] = useState<boolean>(true);
  const [publishing, setPublishing] = useState(false);
  const [publishError, setPublishError] = useState<string | null>(null);
  const [aiError, setAiError] = useState<AiStructureError>(null);

  async function handleContinue() {
    if (!description.trim() || !user) return;
    setStep("loading");
    setAiError(null);

    try {
      const token = await user.getIdToken();
      const res = await fetch("/api/v1/bets/structure", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ description }),
      });

      if (res.status === 429) {
        setAiError("limit");
        setBet({ title: description, winCondition: "", loseCondition: "" });
        setDeadlineLocal(defaultDeadlineLocal());
        setStep("preview");
        return;
      }

      if (!res.ok) {
        setAiError("unavailable");
        setBet({ title: description, winCondition: "", loseCondition: "" });
        setDeadlineLocal(defaultDeadlineLocal());
        setStep("preview");
        return;
      }

      const data = (await res.json()) as {
        question: string;
        winCondition: string;
        loseCondition: string;
        deadline: string;
      };
      setBet({
        title: data.question,
        winCondition: data.winCondition,
        loseCondition: data.loseCondition,
      });
      const d = new Date(data.deadline + "T23:59");
      const pad = (n: number) => n.toString().padStart(2, "0");
      setDeadlineLocal(
        `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`,
      );
      setStep("preview");
    } catch {
      setAiError("unavailable");
      setBet({ title: description, winCondition: "", loseCondition: "" });
      setDeadlineLocal(defaultDeadlineLocal());
      setStep("preview");
    }
  }

  async function handlePublish() {
    if (!user || publishing) return;

    const wagerNumber = Number.parseInt(wager, 10);
    if (!Number.isFinite(wagerNumber) || wagerNumber <= 0) {
      setPublishError("Opening wager must be a positive whole number");
      return;
    }
    const deadlineDate = new Date(deadlineLocal);
    if (Number.isNaN(deadlineDate.getTime()) || deadlineDate.getTime() <= Date.now()) {
      setPublishError("Deadline must be a valid time in the future");
      return;
    }

    setPublishing(true);
    setPublishError(null);

    try {
      const idToken = await user.getIdToken();
      const res = await fetch("/api/v1/markets", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${idToken}` },
        body: JSON.stringify({
          groupId,
          question: bet.title,
          winCondition: bet.winCondition,
          loseCondition: bet.loseCondition,
          deadline: deadlineDate.toISOString(),
          openingStake: wagerNumber,
          creatorOutcome,
        }),
      });

      if (!res.ok) {
        const payload: unknown = await res.json().catch(() => ({}));
        const message =
          typeof payload === "object" && payload !== null && "error" in payload &&
          typeof (payload as { error: unknown }).error === "string"
            ? (payload as { error: string }).error
            : `Request failed (${res.status})`;
        setPublishError(message);
        setPublishing(false);
        return;
      }

      router.push(`/app/groups/${groupId}`);
    } catch (err) {
      setPublishError(err instanceof Error ? err.message : "Unexpected error");
      setPublishing(false);
    }
  }

  return (
    <div className="mx-auto max-w-lg">
      <div className="mb-6">
        <Link href={`/app/groups/${groupId}`} className="text-sm text-zinc-400 hover:text-zinc-200">
          ← Back
        </Link>
        <h1 className="mt-3 text-2xl font-extrabold text-white">New Bet</h1>
        <div className="mt-3 flex items-center gap-2 text-xs font-semibold">
          <span className={step === "input" ? "text-violet-400" : "text-zinc-600"}>① Describe</span>
          <span className="text-zinc-700">→</span>
          <span className={step === "preview" ? "text-violet-400" : "text-zinc-600"}>② Review &amp; publish</span>
        </div>
      </div>

      {step === "input" && (
        <div className="rounded-xl border border-zinc-800 bg-zinc-900 p-6">
          <label className="mb-2 block text-sm font-semibold text-zinc-200">
            Describe your bet
          </label>
          <textarea
            className="w-full rounded-xl border border-zinc-700 bg-zinc-800 px-4 py-3 text-sm text-zinc-100 outline-none placeholder:text-zinc-500 transition focus:border-violet-500 focus:ring-2 focus:ring-violet-500/20"
            rows={3}
            placeholder='e.g. "Mike can&apos;t eat the whole pizza"'
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
          <button
            onClick={handleContinue}
            disabled={!description.trim()}
            className="mt-4 w-full rounded-xl bg-violet-600 py-2.5 text-sm font-extrabold text-white hover:bg-violet-500 disabled:opacity-40"
          >
            Continue →
          </button>
        </div>
      )}

      {step === "loading" && (
        <div className="flex flex-col items-center gap-4 rounded-xl border border-zinc-800 bg-zinc-900 p-10">
          <div className="h-8 w-8 animate-spin rounded-full border-4 border-violet-900 border-t-violet-400" />
          <p className="text-sm text-zinc-400">Structuring your bet…</p>
        </div>
      )}

      {step === "preview" && (
        <div className="flex flex-col gap-4">
          {aiError === "limit" && (
            <div className="rounded-lg border border-amber-800 bg-amber-950 px-3 py-2 text-sm text-amber-300">
              Daily AI limit reached — fill in the fields manually.
            </div>
          )}
          {aiError === "unavailable" && (
            <div className="rounded-lg border border-zinc-700 bg-zinc-800 px-3 py-2 text-sm text-zinc-400">
              AI unavailable — fill in manually.
            </div>
          )}
          <div className="rounded-xl border border-zinc-800 bg-zinc-900 p-6">
            <div className="mb-4 text-sm font-semibold text-zinc-400">
              Review &amp; edit before publishing
            </div>

            <div className="flex flex-col gap-3">
              {(["title", "winCondition", "loseCondition"] as const).map((field) => (
                <div key={field}>
                  <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-zinc-500">
                    {field === "winCondition" ? "Win condition" : field === "loseCondition" ? "Lose condition" : "Title"}
                  </label>
                  <input
                    className="w-full rounded-xl border border-zinc-700 bg-zinc-800 px-4 py-2.5 text-sm text-zinc-100 outline-none transition focus:border-violet-500 focus:ring-2 focus:ring-violet-500/20"
                    value={bet[field]}
                    onChange={(e) => setBet((prev) => ({ ...prev, [field]: e.target.value }))}
                  />
                </div>
              ))}
              <div>
                <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-zinc-500">
                  Deadline
                </label>
                <input
                  type="datetime-local"
                  className="w-full rounded-xl border border-zinc-700 bg-zinc-800 px-4 py-2.5 text-sm text-zinc-100 outline-none transition focus:border-violet-500 focus:ring-2 focus:ring-violet-500/20"
                  value={deadlineLocal}
                  onChange={(e) => setDeadlineLocal(e.target.value)}
                />
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-zinc-800 bg-zinc-900 p-6">
            <label className="mb-2 block text-xs font-semibold uppercase tracking-wide text-zinc-500">
              Your opening wager
            </label>
            <div className="mb-3 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setCreatorOutcome(true)}
                className={[
                  "rounded-lg border-2 px-3 py-2 text-sm font-bold transition-colors",
                  creatorOutcome
                    ? "border-emerald-500 bg-emerald-950 text-emerald-300"
                    : "border-zinc-700 bg-zinc-800 text-zinc-400 hover:bg-zinc-700",
                ].join(" ")}
              >
                YES
              </button>
              <button
                type="button"
                onClick={() => setCreatorOutcome(false)}
                className={[
                  "rounded-lg border-2 px-3 py-2 text-sm font-bold transition-colors",
                  !creatorOutcome
                    ? "border-red-500 bg-red-950 text-red-300"
                    : "border-zinc-700 bg-zinc-800 text-zinc-400 hover:bg-zinc-700",
                ].join(" ")}
              >
                NO
              </button>
            </div>
            <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-zinc-500">
              Coins
            </label>
            <input
              type="number"
              min="1"
              className="w-full rounded-xl border border-zinc-700 bg-zinc-800 px-4 py-2.5 text-sm text-zinc-100 outline-none transition focus:border-violet-500 focus:ring-2 focus:ring-violet-500/20"
              value={wager}
              onChange={(e) => setWager(e.target.value)}
            />
            <p className="mt-2 text-xs text-zinc-500">
              Your full stake goes into the {creatorOutcome ? "YES" : "NO"} pool. Coins deducted on publish.
            </p>
          </div>

          {publishError && (
            <div className="rounded-lg border border-red-800 bg-red-950 p-3 text-sm text-red-300">
              {publishError}
            </div>
          )}

          <button
            onClick={handlePublish}
            disabled={publishing || !user}
            className="w-full rounded-xl bg-violet-600 py-3 text-sm font-extrabold text-white hover:bg-violet-500 disabled:opacity-40"
          >
            {publishing ? "Publishing…" : "Publish"}
          </button>
        </div>
      )}
    </div>
  );
}
