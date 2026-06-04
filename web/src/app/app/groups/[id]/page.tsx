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
import { BetEntryModal } from "@/components/BetEntryModal";
import type { Group, Market, Vote, Transaction } from "@/lib/types";

type MarketWithId = Market & { id: string };

function oddsLabel(pool: number, total: number): string {
  if (total === 0) return "—";
  return Math.round((pool / total) * 100) + "%";
}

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

interface MarketCardProps {
  market: MarketWithId;
  currentUserId: string | undefined;
  groupMemberCount: number;
  onBet: (outcome: boolean) => void;
}

function MarketVotingBanner({ market, currentUserId }: { market: MarketWithId; currentUserId: string | undefined }) {
  const [shouldShow, setShouldShow] = useState(false);

  useEffect(() => {
    // Reset banner when market state changes or user signs out — no banner
    // unless there's an active VOTING market and the current user hasn't voted.
    if (!currentUserId || market.status !== "VOTING") {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setShouldShow(false);
      return;
    }

    // Subscribe to the user's vote for this specific market
    const q = query(
      collection(db, "votes"),
      where("marketId", "==", market.id),
      where("userId", "==", currentUserId)
    );

    const unsub = onSnapshot(q, (snap) => {
      setShouldShow(snap.empty);
    });

    return unsub;
  }, [market.id, market.status, currentUserId]);

  if (!shouldShow) return null;

  return (
    <div className="flex items-center justify-between gap-4 rounded-xl border-2 border-indigo-500 bg-indigo-50 p-4 shadow-sm animate-in fade-in slide-in-from-top-4 duration-500">
      <div className="flex items-center gap-3 min-w-0">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-indigo-600 text-white shadow-sm">
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" className="h-6 w-6">
            <path fillRule="evenodd" d="M9.401 3.003c1.155-2 2.843-2 4 0l8.545 14.85c1.155 2 .31 3.9-2 3.9H4.392c-2.31 0-3.155-1.9-2-3.9l8.545-14.85ZM12 7.25a.75.75 0 0 1 .75.75v4.5a.75.75 0 0 1-1.5 0V8a.75.75 0 0 1 .75-.75Zm0 10a.75.75 0 1 0 0-1.5.75.75 0 0 0 0 1.5Z" clipRule="evenodd" />
          </svg>
        </div>
        <div className="min-w-0">
          <h4 className="text-sm font-black uppercase tracking-tight text-indigo-900">Vote Triggered</h4>
          <p className="truncate text-xs font-medium text-indigo-700">
            Verification needed: <span className="font-bold italic">&ldquo;{market.question}&rdquo;</span>
          </p>
        </div>
      </div>
      <button
        onClick={() => {
          document.getElementById(`market-${market.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }}
        className="shrink-0 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-black uppercase tracking-wider text-white hover:bg-indigo-700 transition-colors shadow-sm"
      >
        Vote Now
      </button>
    </div>
  );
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
      const totalPayout = txs.filter((t) => t.type === "PAYOUT").reduce((s, t) => s + t.amount, 0);
      const totalRefund = txs.filter((t) => t.type === "REFUND").reduce((s, t) => s + t.amount, 0);
      if (totalPayout > 0) {
        setPayoutAmount(totalPayout);
        const seenKey = `payout_seen_${market.id}_${currentUserId}`;
        if (market.status === "RESOLVED" && !localStorage.getItem(seenKey)) {
          localStorage.setItem(seenKey, "1");
          setShowPayoutAnim(true);
        }
      }
      if (totalRefund > 0) setRefundAmount(totalRefund);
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
    setOptimisticVote(outcome);
    setIsEditingVote(false);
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
        setOptimisticVote(null);
      }
    } catch (e) {
      console.error("Failed to vote:", e);
      setOptimisticVote(null);
    } finally {
      setVoting(false);
    }
  }

  const total = market.yesPool + market.noPool;
  const isCreator = currentUserId === market.creatorId;
  const yesOdds = total > 0 ? Math.round((market.yesPool / total) * 100) : 50;
  const noOdds = 100 - yesOdds;

  const statusBadge = {
    OPEN: deadlinePassed ? "bg-amber-900/40 text-amber-400" : "bg-emerald-900/40 text-emerald-400",
    VOTING: "bg-violet-900/40 text-violet-400",
    RESOLVED: "bg-zinc-800 text-zinc-400",
    DISPUTED: "bg-red-900/40 text-red-400",
  }[market.status] ?? "bg-zinc-800 text-zinc-400";

  return (
    <div id={`market-${market.id}`} className="relative overflow-hidden rounded-xl border border-zinc-800 bg-zinc-900 p-5">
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
          <div className="text-base font-bold text-white">{market.question}</div>
          <div className="mt-1 text-xs text-zinc-500">
            {market.status === "RESOLVED"
              ? `Resolved — ${market.resolvedOutcome ? "YES" : "NO"} won`
              : market.status === "DISPUTED"
              ? "Disputed"
              : market.status === "VOTING"
              ? "Voting in progress"
              : deadlinePassed
              ? "Voting available"
              : `Closes in ${countdownLabel}`}
          </div>
        </div>
        <span className={["shrink-0 rounded-full px-2 py-1 text-xs font-semibold", statusBadge].join(" ")}>
          {market.status}
        </span>
      </div>

      {/* YES/NO pool rows */}
      <div className="mb-4 flex flex-col gap-1.5">
        <div
          onClick={market.status === "OPEN" && !deadlinePassed && !isCreator ? () => onBet(true) : undefined}
          className={["flex items-center gap-3 rounded-lg px-3 py-2.5",
            market.status === "OPEN" && !deadlinePassed && !isCreator
              ? "cursor-pointer hover:bg-zinc-800"
              : ""].join(" ")}
        >
          <span className="w-8 text-xs font-extrabold text-emerald-400">YES</span>
          <div className="flex-1">
            <div className="h-1.5 overflow-hidden rounded-full bg-zinc-800">
              <div className="h-full rounded-full bg-emerald-500 transition-all duration-500" style={{ width: `${yesOdds}%` }} />
            </div>
          </div>
          <span className="w-10 text-right text-xs font-bold text-zinc-300">{yesOdds}%</span>
          <span className="w-16 text-right text-xs text-zinc-500">{market.yesPool} coins</span>
        </div>
        <div
          onClick={market.status === "OPEN" && !deadlinePassed && !isCreator ? () => onBet(false) : undefined}
          className={["flex items-center gap-3 rounded-lg px-3 py-2.5",
            market.status === "OPEN" && !deadlinePassed && !isCreator
              ? "cursor-pointer hover:bg-zinc-800"
              : ""].join(" ")}
        >
          <span className="w-8 text-xs font-extrabold text-rose-400">NO</span>
          <div className="flex-1">
            <div className="h-1.5 overflow-hidden rounded-full bg-zinc-800">
              <div className="h-full rounded-full bg-rose-500 transition-all duration-500" style={{ width: `${noOdds}%` }} />
            </div>
          </div>
          <span className="w-10 text-right text-xs font-bold text-zinc-300">{noOdds}%</span>
          <span className="w-16 text-right text-xs text-zinc-500">{market.noPool} coins</span>
        </div>
      </div>

      {isCreator && market.status === "OPEN" && !deadlinePassed && (
        <div className="mb-3 text-center text-xs font-semibold uppercase tracking-wide text-zinc-500">
          Your market
        </div>
      )}

      {/* Action states */}
      {market.status === "OPEN" && deadlinePassed && (
        <button
          onClick={handleTriggerVote}
          disabled={triggering}
          className="w-full rounded-xl bg-violet-600 py-2.5 text-sm font-extrabold text-white hover:bg-violet-500 disabled:opacity-50"
        >
          {triggering ? "Triggering…" : "Trigger Vote"}
        </button>
      )}

      {market.status === "VOTING" && (
        <div className="mt-2 rounded-xl border border-violet-900/50 bg-violet-950/40 p-4">
          <div className="mb-3 text-center">
            <h3 className="font-extrabold text-violet-300">Vote on Outcome</h3>
            <p className="mt-1 text-xs text-zinc-400">
              Resolve to YES: {market.winCondition}
            </p>
          </div>

          <div className="mb-4">
            <div className="mb-1 flex justify-between text-xs font-bold text-zinc-400">
              <span>{votes.length} votes</span>
              <span>{Math.ceil(groupMemberCount * (2 / 3))} needed</span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-zinc-800">
              <div
                className="h-full bg-violet-500 transition-all duration-500"
                style={{ width: `${Math.min(100, (votes.length / Math.ceil(groupMemberCount * (2 / 3))) * 100)}%` }}
              />
            </div>
          </div>

          {(!userVote && optimisticVote === null) || isEditingVote ? (
            <div className="grid grid-cols-2 gap-2">
              <button
                onClick={() => handleVote(true)}
                disabled={voting}
                className="rounded-xl bg-emerald-600 py-2 text-sm font-extrabold text-white hover:bg-emerald-500 disabled:opacity-50"
              >
                Agree (YES)
              </button>
              <button
                onClick={() => handleVote(false)}
                disabled={voting}
                className="rounded-xl bg-rose-600 py-2 text-sm font-extrabold text-white hover:bg-rose-500 disabled:opacity-50"
              >
                Disagree (NO)
              </button>
              {isEditingVote && (userVote || optimisticVote !== null) && (
                <button
                  onClick={() => setIsEditingVote(false)}
                  className="col-span-2 mt-2 text-xs font-semibold text-zinc-400 hover:text-zinc-200"
                >
                  Cancel editing
                </button>
              )}
            </div>
          ) : (
            <div className="text-center">
              <div className="text-sm font-bold text-zinc-200">
                You voted {(userVote ? userVote.outcome : optimisticVote) ? "YES" : "NO"}. Waiting for others…
              </div>
              <button
                onClick={() => setIsEditingVote(true)}
                className="mt-2 text-xs font-semibold text-violet-400 underline hover:text-violet-300"
              >
                Change vote
              </button>
            </div>
          )}
        </div>
      )}

      {market.status === "RESOLVED" && (
        <div className="mt-2 flex items-center justify-between rounded-xl border border-zinc-700 bg-zinc-800/60 px-4 py-3">
          <div className="flex items-center gap-2">
            <span className={["rounded-md px-2 py-0.5 text-xs font-extrabold",
              market.resolvedOutcome ? "bg-emerald-900/60 text-emerald-400" : "bg-rose-900/60 text-rose-400",
            ].join(" ")}>
              {market.resolvedOutcome ? "YES" : "NO"} won
            </span>
            <span className="text-xs text-zinc-500">Market resolved</span>
          </div>
          {payoutAmount !== null && (
            <span className="text-sm font-bold text-emerald-400">+{payoutAmount} coins</span>
          )}
        </div>
      )}

      {market.status === "DISPUTED" && (
        <div className="mt-2 rounded-xl border border-red-900/50 bg-red-950/40 p-3 text-center">
          <div className="font-bold text-red-400">Market disputed — stakes refunded</div>
          {refundAmount !== null && (
            <div className="mt-1 text-xs font-semibold text-red-500">
              Refunded: {refundAmount} coins
            </div>
          )}
        </div>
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
  const [showInvite, setShowInvite] = useState(false);
  const [copied, setCopied] = useState(false);
  const [betModal, setBetModal] = useState<{ market: MarketWithId; outcome: boolean } | null>(null);
  const [voteBannerDismissed, setVoteBannerDismissed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    getDoc(doc(db, "groups", id)).then((snap) => {
      if (cancelled) return;
      if (snap.exists()) setGroup({ id: snap.id, ...snap.data() } as Group & { id: string });
    });
    return () => { cancelled = true; };
  }, [id]);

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
  const votingMarkets = markets.filter((m) => m.status === "VOTING");
  const showVoteBanner = votingMarkets.length > 0 && !voteBannerDismissed;

  async function handleCopy() {
    if (!inviteLink) return;
    await navigator.clipboard.writeText(inviteLink);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <div className="relative">
      {showVoteBanner && (
        <div className="mb-4 flex items-center justify-between gap-3 rounded-xl border border-amber-800 bg-amber-950/60 px-4 py-3">
          <div className="text-sm font-semibold text-amber-300">
            🗳 {votingMarkets.length} {votingMarkets.length === 1 ? "market is" : "markets are"} waiting for your vote!
          </div>
          <button
            onClick={() => setVoteBannerDismissed(true)}
            className="text-xs text-amber-500 hover:text-amber-300"
          >
            Dismiss
          </button>
        </div>
      )}

      <div className="mb-5 flex items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-white">{group?.name ?? "Loading…"}</h1>
          <p className="mt-1 text-sm text-zinc-500">
            {markets.length} {markets.length === 1 ? "market" : "markets"}
          </p>
        </div>
        <button
          onClick={() => setShowInvite(true)}
          className="shrink-0 rounded-lg border border-zinc-700 bg-zinc-800 px-3 py-1.5 text-sm font-semibold text-zinc-300 hover:bg-zinc-700 hover:text-white"
        >
          Invite
        </button>
      </div>

      {marketsLoading ? (
        <div className="flex justify-center py-12">
          <div className="h-6 w-6 animate-spin rounded-full border-4 border-zinc-700 border-t-violet-500" />
        </div>
      ) : markets.length === 0 ? (
        <div className="rounded-xl border border-dashed border-zinc-700 bg-zinc-900 p-10 text-center">
          <p className="font-semibold text-zinc-300">No markets yet</p>
          <p className="mt-1 text-sm text-zinc-500">Tap &quot;+ New Bet&quot; to create the first one.</p>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          {/* Persistent Banners for markets in VOTING state that require a user vote */}
          {markets
            .filter((m) => m.status === "VOTING")
            .map((m) => (
              <MarketVotingBanner key={`alert-${m.id}`} market={m} currentUserId={user?.uid} />
            ))}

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
        className="fixed bottom-6 right-6 flex items-center gap-2 rounded-full bg-violet-600 px-5 py-3 text-sm font-extrabold text-white shadow-lg shadow-violet-900/40 hover:bg-violet-500"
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
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          onClick={(e) => { if (e.target === e.currentTarget) setShowInvite(false); }}
        >
          <div className="w-full max-w-md rounded-2xl border border-zinc-800 bg-zinc-900 p-6 shadow-xl">
            <h2 className="text-lg font-extrabold text-white">Invite to {group?.name}</h2>
            <p className="mt-1 text-sm text-zinc-400">Share this link — anyone with it can join.</p>
            <div className="mt-4 flex items-center gap-2 rounded-xl border border-zinc-700 bg-zinc-800 px-3 py-2.5">
              <span className="flex-1 truncate font-mono text-sm text-zinc-300">
                {inviteLink ?? "Loading…"}
              </span>
              <button
                onClick={handleCopy}
                disabled={!inviteLink}
                className="shrink-0 rounded-lg bg-violet-600 px-3 py-1 text-xs font-semibold text-white hover:bg-violet-500 disabled:opacity-40"
              >
                {copied ? "Copied!" : "Copy"}
              </button>
            </div>
            <button
              onClick={() => setShowInvite(false)}
              className="mt-4 w-full rounded-xl bg-zinc-800 py-2.5 text-sm font-semibold text-zinc-200 hover:bg-zinc-700"
            >
              Close
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
