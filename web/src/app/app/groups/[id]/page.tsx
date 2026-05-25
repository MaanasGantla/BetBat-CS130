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
import { db, auth } from "@/lib/firebase";
import { useAuth } from "@/lib/AuthContext";
import type { Group, Market, Vote, Transaction } from "@/lib/types";

type MarketWithId = Market & { id: string };

function oddsLabel(pool: number, total: number): string {
  if (total === 0) return "—";
  return Math.round((pool / total) * 100) + "%";
}

// Live countdown to a Firestore Timestamp. Re-renders every second.
// Returns the human label and a flag indicating whether the deadline has passed.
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
  onClose: () => void;
}

function BetEntryModal({ market, outcome, onClose }: BetModalProps) {
  // UI shell. Submission to the bet-placement endpoint is wired separately.
  const [amount, setAmount] = useState("50");

  const stakeNum = Number.parseInt(amount, 10);
  const validStake = Number.isFinite(stakeNum) && stakeNum > 0;
  const winPool = outcome ? market.yesPool : market.noPool;
  const totalPool = market.yesPool + market.noPool;

  // Parimutuel payout preview = (stake / (winPool + stake)) * (totalPool + stake).
  // This formula is from the design doc and #11 AC.
  const payoutPreview = validStake
    ? Math.round((stakeNum / (winPool + stakeNum)) * (totalPool + stakeNum))
    : 0;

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
            <span className="font-bold text-zinc-900">{payoutPreview} coins</span>
          </div>
        </div>

        <div className="mt-5 flex gap-2">
          <button
            onClick={onClose}
            className="flex-1 rounded-lg border border-zinc-300 py-2 text-sm font-semibold hover:bg-zinc-50"
          >
            Cancel
          </button>
          <button
            disabled
            className="flex-1 rounded-lg bg-zinc-900 py-2 text-sm font-extrabold text-white opacity-40"
          >
            Confirm
          </button>
        </div>
      </div>
    </div>
  );
}

interface MarketCardProps {
  market: MarketWithId;
  currentUserId: string | undefined;
  groupMemberCount: number;
  onBet: (outcome: boolean) => void;
}

function MarketCard({ market, currentUserId, groupMemberCount, onBet }: MarketCardProps) {
  const { label: countdownLabel, past: deadlinePassed } = useCountdown(market.deadline);

  const [votes, setVotes] = useState<Vote[]>([]);
  const [userVote, setUserVote] = useState<Vote | null>(null);
  const [optimisticVote, setOptimisticVote] = useState<boolean | null>(null);
  const [isEditingVote, setIsEditingVote] = useState(false);
  const [payoutAmount, setPayoutAmount] = useState<number | null>(null);
  const [refundAmount, setRefundAmount] = useState<number | null>(null);
  const [showPayoutAnim, setShowPayoutAnim] = useState(false);
  const [triggering, setTriggering] = useState(false);
  const [voting, setVoting] = useState(false);

  useEffect(() => {
    if (market.status !== "VOTING" && market.status !== "RESOLVED") return;
    const q = query(collection(db, "votes"), where("marketId", "==", market.id));
    const unsub = onSnapshot(q, (snap) => {
      const liveVotes = snap.docs.map((d) => d.data() as Vote);
      setVotes(liveVotes);
      if (currentUserId) {
        setUserVote(liveVotes.find((v) => v.userId === currentUserId) || null);
      }
    });
    return unsub;
  }, [market.id, market.status, currentUserId]);

  useEffect(() => {
    if (market.status !== "RESOLVED" && market.status !== "DISPUTED") return;
    if (!currentUserId) return;
    const q = query(
      collection(db, "transactions"),
      where("marketId", "==", market.id),
      where("userId", "==", currentUserId)
    );
    const unsub = onSnapshot(q, (snap) => {
      const txs = snap.docs.map((d) => d.data() as Transaction);
      const payoutTx = txs.find((t) => t.type === "PAYOUT");
      const refundTx = txs.find((t) => t.type === "REFUND");
      if (payoutTx) {
        setPayoutAmount(payoutTx.amount);
        if (market.status === "RESOLVED") setShowPayoutAnim(true);
      }
      if (refundTx) setRefundAmount(refundTx.amount);
    });
    return unsub;
  }, [market.id, market.status, currentUserId]);

  useEffect(() => {
    if (showPayoutAnim) {
      const timer = setTimeout(() => setShowPayoutAnim(false), 4000);
      return () => clearTimeout(timer);
    }
  }, [showPayoutAnim]);

  async function handleTriggerVote() {
    setTriggering(true);
    try {
      const token = await auth.currentUser?.getIdToken();
      const res = await fetch(`/api/v1/markets/${market.id}/vote/trigger`, {
        method: "POST",
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        alert(`Server Error: ${data.error || res.statusText}`);
      }
    } catch (e) {
      console.error("Failed to trigger vote:", e);
    } finally {
      setTriggering(false);
    }
  }

  async function handleVote(outcome: boolean) {
    setVoting(true);
    setOptimisticVote(outcome); // Instantly update the UI
    setIsEditingVote(false); // Hide the buttons if we were editing
    try {
      const token = await auth.currentUser?.getIdToken();
      const res = await fetch(`/api/v1/markets/${market.id}/vote`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token && { Authorization: `Bearer ${token}` }),
        },
        body: JSON.stringify({ outcome }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        alert(`Server Error: ${data.error || res.statusText}`);
        setOptimisticVote(null); // Revert on failure
      }
    } catch (e) {
      console.error("Failed to vote:", e);
      setOptimisticVote(null); // Revert on network failure
    } finally {
      setVoting(false);
    }
  }

  const total = market.yesPool + market.noPool;
  const isCreator = currentUserId === market.creatorId;

  return (
    <div className="relative overflow-hidden rounded-xl border border-zinc-200 bg-white p-5">
      {showPayoutAnim && payoutAmount !== null && (
        <div className="absolute inset-0 z-10 flex items-center justify-center bg-emerald-500/90 backdrop-blur-sm animate-in fade-in zoom-in duration-500">
          <div className="text-center text-white">
            <div className="mb-2 animate-bounce text-5xl font-black">+{payoutAmount}</div>
            <div className="font-bold uppercase tracking-widest text-emerald-100">Coins Won!</div>
          </div>
        </div>
      )}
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

      {/* Action row depending on market status */}
      {market.status === "OPEN" ? (
        deadlinePassed ? (
          <div className="mt-4">
            <button
              onClick={handleTriggerVote}
              disabled={triggering}
              className="w-full rounded-lg bg-indigo-600 py-3 text-sm font-extrabold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              {triggering ? "Triggering..." : "Trigger Vote"}
            </button>
          </div>
        ) : (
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
        )
      ) : market.status === "VOTING" ? (
        <div className="mt-4 rounded-xl border-2 border-indigo-100 bg-indigo-50 p-4">
          <div className="mb-3 text-center">
            <h3 className="font-extrabold text-indigo-900">Vote on Outcome</h3>
            <p className="mt-1 text-xs text-indigo-700">
              Resolve to YES: {market.winCondition}
            </p>
          </div>

          <div className="mb-4">
            <div className="mb-1 flex justify-between text-xs font-bold text-indigo-800">
              <span>{votes.length} votes</span>
              <span>{Math.ceil(groupMemberCount * (2 / 3))} needed</span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-indigo-200">
              <div
                className="h-full bg-indigo-600 transition-all duration-500"
                style={{ width: `${Math.min(100, (votes.length / Math.ceil(groupMemberCount * (2 / 3))) * 100)}%` }}
              />
            </div>
          </div>

          {(!userVote && optimisticVote === null) || isEditingVote ? (
            <div className="grid grid-cols-2 gap-2">
              <button
                onClick={() => handleVote(true)}
                disabled={voting}
                className="rounded-lg bg-emerald-600 py-2 text-sm font-extrabold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                Agree (YES)
              </button>
              <button
                onClick={() => handleVote(false)}
                disabled={voting}
                className="rounded-lg bg-red-600 py-2 text-sm font-extrabold text-white hover:bg-red-700 disabled:opacity-50"
              >
                Disagree (NO)
              </button>
              {isEditingVote && (userVote || optimisticVote !== null) && (
                <button
                  onClick={() => setIsEditingVote(false)}
                  className="col-span-2 mt-2 text-xs font-semibold text-indigo-600 hover:text-indigo-800"
                >
                  Cancel editing
                </button>
              )}
            </div>
          ) : (
            <div className="text-center">
              <div className="text-sm font-bold text-indigo-800">
                You voted {(userVote ? userVote.outcome : optimisticVote) ? "YES" : "NO"}. Waiting for others…
              </div>
              <button
                onClick={() => setIsEditingVote(true)}
                className="mt-2 text-xs font-semibold text-indigo-600 underline hover:text-indigo-800"
              >
                Change vote
              </button>
            </div>
          )}
        </div>
      ) : market.status === "RESOLVED" ? (
        <div className="mt-4 text-center">
          <div className="inline-block rounded-full bg-emerald-100 px-4 py-2 font-bold text-emerald-800">
            Market Resolved
          </div>
          {payoutAmount !== null && (
            <div className="mt-2 text-sm font-bold text-emerald-600">
              You won {payoutAmount} coins!
            </div>
          )}
        </div>
      ) : market.status === "DISPUTED" ? (
        <div className="mt-4 rounded-lg bg-red-100 p-3 text-center">
          <div className="font-bold text-red-800">Market disputed — stakes refunded</div>
          {refundAmount !== null && (
            <div className="mt-1 text-xs font-semibold text-red-600">
              Refunded: {refundAmount} coins
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}

export default function GroupFeedPage() {
  const { id } = useParams<{ id: string }>();
  const { user } = useAuth();
  const [group, setGroup] = useState<(Group & { id: string }) | null>(null);
  const [markets, setMarkets] = useState<MarketWithId[]>([]);
  const [marketsLoading, setMarketsLoading] = useState(true);
  const [showInvite, setShowInvite] = useState(false);
  const [copied, setCopied] = useState(false);
  const [betModal, setBetModal] = useState<{ market: MarketWithId; outcome: boolean } | null>(
    null,
  );

  // Load group metadata once.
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

  // Live subscription to this group's markets, newest first.
  // Per design doc §3 / #11 AC: "appears in the group feed for all members within 2 seconds".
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

  const inviteLink = group ? `${window.location.origin}/join/${group.inviteCode}` : null;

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
              groupMemberCount={group?.memberCount ?? 1}
              onBet={(outcome) => setBetModal({ market, outcome })}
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
          onClose={() => setBetModal(null)}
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
