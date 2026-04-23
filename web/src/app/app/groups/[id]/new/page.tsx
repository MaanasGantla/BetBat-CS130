"use client";

import { useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";

type StructuredBet = {
  title: string;
  winCondition: string;
  loseCondition: string;
  deadline: string;
};

export default function NewBetPage() {
  const params = useParams<{ id: string }>();
  const groupId = params.id;

  const [step, setStep] = useState<"input" | "loading" | "preview">("input");
  const [description, setDescription] = useState("");
  const [bet, setBet] = useState<StructuredBet>({
    title: "",
    winCondition: "",
    loseCondition: "",
    deadline: "",
  });
  const [wager, setWager] = useState("50");

  function handleContinue() {
    if (!description.trim()) return;
    setStep("loading");
    // todo: replace with real /api/v1/bets/structure call
    setTimeout(() => {
      setBet({
        title: description,
        winCondition: "The stated outcome occurs",
        loseCondition: "The stated outcome does not occur",
        deadline: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000)
          .toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }),
      });
      setStep("preview");
    }, 1500);
  }

  return (
    <div className="mx-auto max-w-lg">
      <div className="mb-6 flex items-center gap-3">
        <Link href={`/app/groups/${groupId}`} className="text-sm text-zinc-500 hover:text-zinc-800">
          ← Back
        </Link>
        <h1 className="text-2xl font-extrabold">New Bet</h1>
      </div>

      {step === "input" && (
        <div className="rounded-xl border border-zinc-200 bg-white p-6">
          <label className="mb-2 block text-sm font-semibold text-zinc-700">
            Describe your bet
          </label>
          <textarea
            className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm outline-none focus:border-zinc-900"
            rows={3}
            placeholder='e.g. "Mike can&apos;t eat the whole pizza"'
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
          <button
            onClick={handleContinue}
            disabled={!description.trim()}
            className="mt-4 w-full rounded-lg bg-zinc-900 py-2.5 text-sm font-extrabold text-white disabled:opacity-40"
          >
            Continue
          </button>
        </div>
      )}

      {step === "loading" && (
        <div className="flex flex-col items-center gap-4 rounded-xl border border-zinc-200 bg-white p-10">
          <div className="h-8 w-8 animate-spin rounded-full border-4 border-zinc-200 border-t-zinc-900" />
          <p className="text-sm text-zinc-600">Structuring your bet…</p>
        </div>
      )}

      {step === "preview" && (
        <div className="flex flex-col gap-4">
          <div className="rounded-xl border border-zinc-200 bg-white p-6">
            <div className="mb-4 text-sm font-semibold text-zinc-500">AI-structured preview · all fields editable</div>

            <div className="flex flex-col gap-3">
              {(["title", "winCondition", "loseCondition", "deadline"] as const).map((field) => (
                <div key={field}>
                  <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-zinc-400">
                    {field === "winCondition"
                      ? "Win condition"
                      : field === "loseCondition"
                        ? "Lose condition"
                        : field.charAt(0).toUpperCase() + field.slice(1)}
                  </label>
                  <input
                    className="w-full rounded-lg border border-zinc-200 px-3 py-2 text-sm outline-none focus:border-zinc-900"
                    value={bet[field]}
                    onChange={(e) => setBet((prev) => ({ ...prev, [field]: e.target.value }))}
                  />
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-xl border border-zinc-200 bg-white p-6">
            <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-zinc-400">
              Your opening wager (coins)
            </label>
            <input
              type="number"
              min="1"
              className="w-full rounded-lg border border-zinc-200 px-3 py-2 text-sm outline-none focus:border-zinc-900"
              value={wager}
              onChange={(e) => setWager(e.target.value)}
            />
          </div>

          <button
            onClick={() => alert("todo: wire up publish")}
            className="w-full rounded-lg bg-zinc-900 py-3 text-sm font-extrabold text-white"
          >
            Publish
          </button>
        </div>
      )}
    </div>
  );
}
