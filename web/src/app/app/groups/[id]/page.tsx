"use client";

import { useState, useEffect } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { doc, getDoc } from "firebase/firestore";
import { db } from "../../../../lib/firebase";
import type { Group } from "../../../../lib/types";

const demoMarkets = [
  {
    id: "market-1",
    question: "Mike can't eat the whole pizza",
    winCondition: "Mike finishes the entire pizza",
    loseCondition: "Mike leaves at least one slice",
    deadline: "Apr 25, 2026 • 8:00 PM",
    yesPool: 340,
    noPool: 160,
    recentBets: [
      { user: "Arnav", outcome: "Yes", amount: 100 },
      { user: "Skylar", outcome: "No", amount: 80 },
      { user: "Dhruv", outcome: "Yes", amount: 120 },
    ],
  },
  {
    id: "market-2",
    question: "CS130 midterm avg will be above 80",
    winCondition: "Class average ≥ 80",
    loseCondition: "Class average < 80",
    deadline: "Apr 30, 2026 • 11:59 PM",
    yesPool: 200,
    noPool: 300,
    recentBets: [
      { user: "Imaan", outcome: "No", amount: 150 },
      { user: "Maanas", outcome: "Yes", amount: 200 },
    ],
  },
];

function oddsLabel(pool: number, total: number) {
  if (total === 0) return "—";
  return Math.round((pool / total) * 100) + "%";
}

export default function GroupFeedPage() {
  const { id } = useParams<{ id: string }>();
  const [group, setGroup] = useState<(Group & { id: string }) | null>(null);
  const [showInvite, setShowInvite] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    getDoc(doc(db, "groups", id)).then((snap) => {
      if (snap.exists()) setGroup({ id: snap.id, ...snap.data() } as Group & { id: string });
    });
  }, [id]);

  const inviteLink = group
    ? `${window.location.origin}/join/${group.inviteCode}`
    : null;

  async function handleCopy() {
    if (!inviteLink) return;
    await navigator.clipboard.writeText(inviteLink);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <div className="relative">
      <div className="mb-5 flex items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold">{group?.name ?? "Loading…"}</h1>
          <p className="mt-1 text-sm text-zinc-500">Open markets · demo data</p>
        </div>
        <button
          onClick={() => setShowInvite(true)}
          className="shrink-0 rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-sm font-semibold hover:bg-zinc-50"
        >
          Invite
        </button>
      </div>

      <div className="flex flex-col gap-4">
        {demoMarkets.map((m) => {
          const total = m.yesPool + m.noPool;
          return (
            <div key={m.id} className="rounded-xl border border-zinc-200 bg-white p-5">
              <div className="mb-3">
                <div className="text-base font-bold">{m.question}</div>
                <div className="mt-1 text-xs text-zinc-500">Closes {m.deadline}</div>
              </div>

              <div className="mb-4 grid grid-cols-2 gap-3">
                <button className="rounded-lg border-2 border-emerald-500 bg-emerald-50 px-4 py-3 text-left">
                  <div className="text-xs font-semibold text-emerald-700">YES</div>
                  <div className="mt-0.5 text-lg font-extrabold text-emerald-900">
                    {oddsLabel(m.yesPool, total)}
                  </div>
                  <div className="text-xs text-zinc-500">{m.yesPool} coins in pool</div>
                </button>
                <button className="rounded-lg border-2 border-red-400 bg-red-50 px-4 py-3 text-left">
                  <div className="text-xs font-semibold text-red-700">NO</div>
                  <div className="mt-0.5 text-lg font-extrabold text-red-900">
                    {oddsLabel(m.noPool, total)}
                  </div>
                  <div className="text-xs text-zinc-500">{m.noPool} coins in pool</div>
                </button>
              </div>

              <div className="border-t border-zinc-100 pt-3">
                <div className="mb-1.5 text-xs font-semibold text-zinc-400">Recent bets</div>
                <div className="flex flex-col gap-1">
                  {m.recentBets.map((b, i) => (
                    <div key={i} className="flex items-center justify-between text-sm">
                      <span className="font-medium text-zinc-800">{b.user}</span>
                      <span className={["font-semibold", b.outcome === "Yes" ? "text-emerald-600" : "text-red-500"].join(" ")}>
                        {b.outcome} · {b.amount} coins
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <Link
        href={`/app/groups/${id}/new`}
        className="fixed bottom-6 right-6 rounded-full bg-zinc-900 px-5 py-3 text-sm font-extrabold text-white shadow-lg"
        aria-label="New Bet"
      >
        + New Bet
      </Link>

      {showInvite && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          onClick={(e) => { if (e.target === e.currentTarget) setShowInvite(false); }}
        >
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
            <h2 className="text-lg font-extrabold">Invite to {group?.name}</h2>
            <p className="mt-1 text-sm text-zinc-500">
              Share this link — anyone with it can join.
            </p>
            <div className="mt-4 flex items-center gap-2 rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2">
              <span className="flex-1 truncate font-mono text-sm">{inviteLink ?? "Loading…"}</span>
              <button
                onClick={handleCopy}
                disabled={!inviteLink}
                className="shrink-0 rounded-md bg-zinc-900 px-2 py-1 text-xs font-semibold text-white disabled:opacity-40"
              >
                {copied ? "Copied!" : "Copy"}
              </button>
            </div>
            <button
              onClick={() => setShowInvite(false)}
              className="mt-4 w-full rounded-lg bg-zinc-100 py-2 text-sm font-semibold hover:bg-zinc-200"
            >
              Close
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
