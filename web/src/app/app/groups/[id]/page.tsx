"use client";

import { useState, useEffect } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import {
  doc,
  getDoc,
  collection,
  query,
  where,
  orderBy,
  onSnapshot,
  Timestamp,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import { useAuth } from "@/lib/AuthContext";
import { payoutPreview } from "@/lib/bet-validation";
import type { Group, Market } from "@/lib/types";

type MarketWithId = Market & { id: string };

function oddsLabel(pool: number, total: number): string {
  if (total === 0) return "—";
  return Math.round((pool / total) * 100) + "%";
}

// live countdown — re-renders every second
function useCountdown(deadline: Timestamp): { label: string; past: boolean } {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const target = deadline.toMillis();
  const diff = target - now;
  if (diff <= 0) return { label: "Closed", past: true };

  const totalSeconds = Math.floor(diff / 1000);
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  if (days > 0) return { label: `${days}d ${hours}h`, past: false };
  if (hours > 0) return { label: `${hours}h ${minutes}m`, past: false };
  if (minutes > 0) return { label: `${minutes}m ${seconds}s`, past: false };
  return { label: `${seconds}s`, past: false };
}

interface BetModalProps {
  market: MarketWithId;
  outcome: boolean;
  userBalance: number;
  onClose: () => void;
  onConfirm: (marketId: string, outcome: boolean, amount: number) => Promise<string | null>;
}

function BetEntryModal({ market, outcome, userBalance, onClose, onConfirm }: BetModalProps) {
  const [amount, setAmount] = useState("50");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const stakeNum = Number.parseInt(amount, 10);
  const validStake = Number.isFinite(stakeNum) && stakeNum > 0;
  const winPool = outcome ? market.yesPool : market.noPool;
  const totalPool = market.yesPool + market.noPool;
  const preview = validStake ? payoutPreview(stakeNum, winPool, totalPool) : 0;

  async function handleConfirm() {
    if (!validStake) return;
    setLoading(true);
    setError(null);
    const err = await onConfirm(market.id, outcome, stakeNum);
    if (err) {
      setError(err);
      setLoading(false);
    } else {
      onClose();
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
        <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-zinc-400">
          Place a bet on
        </div>
        <h2 className="text-lg font-extrabold">{market.question}</h2>
        <div className="mt-2 inline-block rounded-md bg-zinc-100 px-2 py-1 text-xs font-bold">
          You picked: {outcome ? "YES" : "NO"}
        </div>
        <div className="mt-1 text-xs text-zinc-500">Your balance: {userBalance} coins</div>

        <label className="mt-5 mb-1 block text-xs font-semibold uppercase tracking-wide text-zinc-400">
          Coins to wager
        </label>
        <input
          type="number"
          min="1"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm outline-none focus:border-zinc-900"
        />

        <div className="mt-3 rounded-lg bg-zinc-50 p-3 text-sm">
          <div className="flex justify-between text-zinc-500">
            <span>Estimated payout if you win</span>
            <span className="font-bold text-zinc-900">{preview} coins</span>
          </div>
        </div>

        {error && (
          <div className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">
            {error}
          </div>
        )}

        <div className="mt-5 flex gap-2">
          <button
            onClick={onClose}
            disabled={loading}
            className="flex-1 rounded-lg border border-zinc-300 py-2 text-sm font-semibold hover:bg-zinc-50 disabled:opacity-40"
          >
            Cancel
          </button>
          <button
            onClick={handleConfirm}
            disabled={!validStake || loading}
            className="flex-1 rounded-lg bg-zinc-900 py-2 text-sm font-extrabold text-white disabled:opacity-40"
          >
            {loading ? "Placing…" : "Confirm"}
          </button>
        </div>
      </div>
    </div>
  );
}

interface MarketCardProps {
  market: MarketWithId;
  currentUserId: string | undefined;
  memberCount: number;
  onBet: (outcome: boolean) => void;
  onTriggerVote: (marketId: string) => Promise<void>;
  onVote: (marketId: string, outcome: boolean) => Promise<void>;
}

function MarketCard({
  market,
  currentUserId,
  memberCount,
  onBet,
  onTriggerVote,
  onVote,
}: MarketCardProps) {
  const { label: countdownLabel, past: deadlinePassed } = useCountdown(market.deadline);
  const total = market.yesPool + market.noPool;
  const isCreator = currentUserId === market.creatorId;

  // fetch whether this user has already voted (for VOTING markets only)
  const [userVote, setUserVote] = useState<boolean | null | "loading">("loading");
  const [voteLoading, setVoteLoading] = useState(false);
  const [triggerLoading, setTriggerLoading] = useState(false);

  useEffect(() => {
    if (market.status !== "VOTING" || !currentUserId) {
      setUserVote(null);
      return;
    }
    getDoc(doc(db, "votes", `${market.id}_${currentUserId}`)).then((snap) => {
      setUserVote(snap.exists() ? (snap.data()!.outcome as boolean) : null);
    });
  }, [market.id, market.status, currentUserId]);

  const yesVotes = market.voteYesCount ?? 0;
  const noVotes = market.voteNoCount ?? 0;
  const totalVotes = yesVotes + noVotes;
  const threshold = memberCount > 0 ? Math.ceil((2 / 3) * memberCount) : 0;

  async function handleTrigger() {
    setTriggerLoading(true);
    await onTriggerVote(market.id);
    setTriggerLoading(false);
  }

  async function handleVote(outcome: boolean) {
    setVoteLoading(true);
    await onVote(market.id, outcome);
    setUserVote(outcome);
    setVoteLoading(false);
  }

  return (
    <div className="rounded-xl border border-zinc-200 bg-white p-5">
      <div className="mb-3 flex items-start justify-between gap-3">
        <div className="flex-1">
          <div className="text-base font-bold">{market.question}</div>
          <div className="mt-1 text-xs text-zinc-500">
            {deadlinePassed ? "Closed" : `Closes in ${countdownLabel}`}
          </div>
        </div>
        <span
          className={[
            "shrink-0 rounded-full px-2 py-1 text-xs font-semibold",
            market.status === "OPEN" && !deadlinePassed
              ? "bg-emerald-100 text-emerald-800"
              : market.status === "RESOLVED"
                ? "bg-blue-100 text-blue-800"
                : market.status === "DISPUTED"
                  ? "bg-red-100 text-red-800"
                  : "bg-amber-100 text-amber-800",
          ].join(" ")}
        >
          {market.status}
        </span>
      </div>

      <div className="mb-4 grid grid-cols-2 gap-3">
        <div className="rounded-lg border-2 border-emerald-500 bg-emerald-50 px-4 py-3 text-left">
          <div className="text-xs font-semibold text-emerald-700">YES</div>
          <div className="mt-0.5 text-lg font-extrabold text-emerald-900">
            {oddsLabel(market.yesPool, total)}
          </div>
          <div className="text-xs text-zinc-500">{market.yesPool} coins in pool</div>
        </div>
        <div className="rounded-lg border-2 border-red-400 bg-red-50 px-4 py-3 text-left">
          <div className="text-xs font-semibold text-red-700">NO</div>
          <div className="mt-0.5 text-lg font-extrabold text-red-900">
            {oddsLabel(market.noPool, total)}
          </div>
          <div className="text-xs text-zinc-500">{market.noPool} coins in pool</div>
        </div>
      </div>

      {/* action row — depends on market status */}
      {market.status === "RESOLVED" ? (
        <div className="rounded-lg bg-blue-50 px-3 py-3 text-center">
          <div className="text-xs font-semibold uppercase tracking-wide text-blue-500">
            Resolved
          </div>
          <div className="mt-1 text-sm font-extrabold text-blue-900">
            Outcome: {market.resolvedOutcome ? "YES" : "NO"}
          </div>
        </div>
      ) : market.status === "DISPUTED" ? (
        <div className="rounded-lg bg-red-50 px-3 py-2 text-center text-xs font-semibold text-red-700">
          No consensus reached — stakes refunded
        </div>
      ) : market.status === "VOTING" ? (
        <div>
          <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-zinc-500">
            Community vote — {threshold} of {memberCount} needed
          </div>
          <div className="mb-1 flex justify-between text-xs text-zinc-500">
            <span>YES {yesVotes}</span>
            <span>NO {noVotes}</span>
          </div>
          <div className="mb-3 h-2 w-full rounded-full bg-zinc-200">
            <div
              className="h-2 rounded-full bg-emerald-500 transition-all"
              style={{
                width: `${threshold > 0 ? Math.min((totalVotes / memberCount) * 100, 100) : 0}%`,
              }}
            />
          </div>
          {userVote === "loading" ? (
            <div className="text-center text-xs text-zinc-400">Loading…</div>
          ) : userVote !== null ? (
            <div className="rounded-lg bg-zinc-100 px-3 py-2 text-center text-xs font-semibold text-zinc-600">
              You voted {userVote ? "YES (Agree)" : "NO (Disagree)"} — waiting for others
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2">
              <button
                onClick={() => handleVote(true)}
                disabled={voteLoading}
                className="rounded-lg border border-emerald-500 bg-white px-3 py-2 text-sm font-bold text-emerald-700 hover:bg-emerald-50 disabled:opacity-40"
              >
                Agree (YES)
              </button>
              <button
                onClick={() => handleVote(false)}
                disabled={voteLoading}
                className="rounded-lg border border-red-400 bg-white px-3 py-2 text-sm font-bold text-red-600 hover:bg-red-50 disabled:opacity-40"
              >
                Disagree (NO)
              </button>
            </div>
          )}
        </div>
      ) : deadlinePassed ? (
        // OPEN but deadline passed — show trigger button
        <button
          onClick={handleTrigger}
          disabled={triggerLoading}
          className="w-full rounded-lg bg-amber-500 py-2 text-sm font-extrabold text-white hover:bg-amber-600 disabled:opacity-40"
        >
          {triggerLoading ? "Starting vote…" : "Trigger Vote"}
        </button>
      ) : (
        // OPEN, deadline not passed — normal bet buttons
        <>
          {isCreator && (
            <div className="mb-2 text-center text-xs font-semibold uppercase tracking-wide text-zinc-400">
              Your market
            </div>
          )}
          <div className="grid grid-cols-2 gap-2">
            <button
              onClick={() => onBet(true)}
              className="rounded-lg border border-emerald-500 bg-white px-3 py-2 text-sm font-bold text-emerald-700 hover:bg-emerald-50"
            >
              Bet YES
            </button>
            <button
              onClick={() => onBet(false)}
              className="rounded-lg border border-red-400 bg-white px-3 py-2 text-sm font-bold text-red-600 hover:bg-red-50"
            >
              Bet NO
            </button>
          </div>
        </>
      )}
    </div>
  );
}

export default function GroupFeedPage() {
  const { id } = useParams<{ id: string }>();
  const { user } = useAuth();
  const [group, setGroup] = useState<(Group & { id: string }) | null>(null);
  const [markets, setMarkets] = useState<MarketWithId[]>([]);
  const [marketsLoading, setMarketsLoading] = useState(true);
  const [userBalance, setUserBalance] = useState(0);
  const [showInvite, setShowInvite] = useState(false);
  const [copied, setCopied] = useState(false);
  const [betModal, setBetModal] = useState<{ market: MarketWithId; outcome: boolean } | null>(
    null,
  );

  // load group metadata once
  useEffect(() => {
    let cancelled = false;
    getDoc(doc(db, "groups", id)).then((snap) => {
      if (cancelled) return;
      if (snap.exists()) {
        setGroup({ id: snap.id, ...snap.data() } as Group & { id: string });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [id]);

  // live subscription to this group's markets, newest first
  useEffect(() => {
    const q = query(
      collection(db, "markets"),
      where("groupId", "==", id),
      orderBy("created_at", "desc"),
    );
    const unsub = onSnapshot(q, (snap) => {
      const live = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Market) }));
      setMarkets(live);
      setMarketsLoading(false);
    });
    return unsub;
  }, [id]);

  // live user balance subscription
  useEffect(() => {
    if (!user?.uid) return;
    const userRef = doc(db, "users", user.uid);
    const unsub = onSnapshot(userRef, (snap) => {
      if (snap.exists()) {
        setUserBalance((snap.data()?.balance as number) ?? 0);
      }
    });
    return unsub;
  }, [user?.uid]);

  const inviteLink = group ? `${window.location.origin}/join/${group.inviteCode}` : null;

  async function handleCopy() {
    if (!inviteLink) return;
    await navigator.clipboard.writeText(inviteLink);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  async function handleConfirmBet(
    marketId: string,
    outcome: boolean,
    amount: number,
  ): Promise<string | null> {
    if (!user) return "Not signed in";

    const token = await user.getIdToken();
    const res = await fetch(`/api/v1/markets/${marketId}/bets`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ outcome, amount }),
    });

    if (res.ok) return null;

    const data = await res.json().catch(() => ({}));
    return (data as { error?: string }).error ?? "Something went wrong";
  }

  async function handleTriggerVote(marketId: string) {
    if (!user) return;
    const token = await user.getIdToken();
    await fetch(`/api/v1/markets/${marketId}/vote/trigger`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
    });
  }

  async function handleVote(marketId: string, outcome: boolean) {
    if (!user) return;
    const token = await user.getIdToken();
    await fetch(`/api/v1/markets/${marketId}/vote`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ outcome }),
    });
  }

  return (
    <div className="relative">
      <div className="mb-5 flex items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold">{group?.name ?? "Loading…"}</h1>
          <p className="mt-1 text-sm text-zinc-500">
            {markets.length} {markets.length === 1 ? "market" : "markets"}
          </p>
        </div>
        <button
          onClick={() => setShowInvite(true)}
          className="shrink-0 rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-sm font-semibold hover:bg-zinc-50"
        >
          Invite
        </button>
      </div>

      {marketsLoading ? (
        <div className="flex justify-center py-12">
          <div className="h-6 w-6 animate-spin rounded-full border-4 border-zinc-200 border-t-zinc-900" />
        </div>
      ) : markets.length === 0 ? (
        <div className="rounded-xl border border-dashed border-zinc-300 bg-white p-10 text-center">
          <p className="font-semibold text-zinc-700">No markets yet</p>
          <p className="mt-1 text-sm text-zinc-500">
            Tap &quot;+ New Bet&quot; to create the first one.
          </p>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          {markets.map((market) => (
            <MarketCard
              key={market.id}
              market={market}
              currentUserId={user?.uid}
              memberCount={group?.memberCount ?? 0}
              onBet={(outcome) => setBetModal({ market, outcome })}
              onTriggerVote={handleTriggerVote}
              onVote={handleVote}
            />
          ))}
        </div>
      )}

      <Link
        href={`/app/groups/${id}/new`}
        className="fixed bottom-6 right-6 rounded-full bg-zinc-900 px-5 py-3 text-sm font-extrabold text-white shadow-lg"
        aria-label="New Bet"
      >
        + New Bet
      </Link>

      {betModal && (
        <BetEntryModal
          market={betModal.market}
          outcome={betModal.outcome}
          userBalance={userBalance}
          onClose={() => setBetModal(null)}
          onConfirm={handleConfirmBet}
        />
      )}

      {showInvite && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowInvite(false);
          }}
        >
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
            <h2 className="text-lg font-extrabold">Invite to {group?.name}</h2>
            <p className="mt-1 text-sm text-zinc-500">
              Share this link — anyone with it can join.
            </p>
            <div className="mt-4 flex items-center gap-2 rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2">
              <span className="flex-1 truncate font-mono text-sm">
                {inviteLink ?? "Loading…"}
              </span>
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
