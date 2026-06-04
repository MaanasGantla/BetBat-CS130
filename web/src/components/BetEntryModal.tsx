"use client";

import { useState } from "react";
import type { Market } from "@/lib/types";
import { useAuth } from "@/lib/AuthContext";
import { useUserBalance } from "@/lib/useUserBalance";

// Parimutuel payout preview = (stake / (winPool + stake)) * (totalPool + stake)
//
// This matches the canonical payout formula in the BetBat design doc
// (§3 Data Model + parimutuel logic). Kept as a pure function so the modal
// can render the preview locally without re-entering the server-side
// transaction logic that performs the actual debit and payout.
//
// Pre: stake > 0, all pool values non-negative.
// Post: returns an integer coin count (rounded), or 0 if stake is invalid.
function previewPayout(stake: number, winPool: number, totalPool: number): number {
  if (!Number.isFinite(stake) || stake <= 0) return 0;
  return Math.round((stake / (winPool + stake)) * (totalPool + stake));
}

export interface BetEntryModalProps {
  market: Market & { id: string };
  outcome: boolean;
  onClose: () => void;
}

// Maps server-side HTTP responses from POST /api/v1/markets/:id/bets to a
// concise, user-facing error string. The server returns specific status
// codes that this modal can use to compose targeted messages without
// leaking server internals.
//
// Reference: docs/API.md + web/src/app/api/v1/markets/[id]/bets/route.ts
function describeBetError(status: number, body: { error?: string }): string {
  if (status === 401) return "You need to sign in again to place a bet.";
  if (status === 403) return "You can only bet on markets in groups you've joined.";
  if (status === 404) return "This market no longer exists. Refresh and try again.";
  if (status === 409) return "This market is no longer accepting bets.";
  if (status === 400 && body.error === "Insufficient balance") return "Not enough coins for that wager.";
  if (status === 400 && body.error) return body.error;
  if (status === 400) return "Bet rejected. Check the amount and try again.";
  return "Something went wrong. Try again in a moment.";
}

export function BetEntryModal({ market, outcome, onClose }: BetEntryModalProps) {
  const [amount, setAmount] = useState("50");
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const { user } = useAuth();
  const balance = useUserBalance(user?.uid);

  const stakeNum = Number.parseInt(amount, 10);
  const validStake = Number.isFinite(stakeNum) && stakeNum > 0;
  const winPool = outcome ? market.yesPool : market.noPool;
  const totalPool = market.yesPool + market.noPool;
  const payoutPreview = validStake ? previewPayout(stakeNum, winPool, totalPool) : 0;

  const insufficient = balance !== null && validStake && stakeNum > balance;
  const confirmDisabled = balance === null || !validStake || insufficient || submitting;

  async function handleConfirm() {
    if (confirmDisabled || !user) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      const token = await user.getIdToken();
      const res = await fetch(`/api/v1/markets/${market.id}/bets`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ amount: stakeNum, outcome }),
      });
      if (res.status === 201) {
        // Pool totals + balance update via existing onSnapshot subscriptions —
        // closing the modal lets those animate naturally on the underlying card.
        onClose();
        return;
      }
      const body = await res.json().catch(() => ({}));
      setSubmitError(describeBetError(res.status, body));
    } catch {
      setSubmitError("Network error. Check your connection and try again.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-md rounded-2xl border border-zinc-800 bg-zinc-900 p-6 shadow-xl">
        <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-zinc-500">
          Place a bet on
        </div>
        <h2 className="text-lg font-extrabold text-white">{market.question}</h2>
        <div className="mt-2 inline-block rounded-md bg-zinc-800 px-2 py-1 text-xs font-bold text-zinc-300">
          You picked: {outcome ? "YES" : "NO"}
        </div>

        <div className="mt-5 flex items-center justify-between rounded-lg bg-zinc-800 px-3 py-2 text-sm">
          <span className="text-zinc-400">Your balance</span>
          {balance === null ? (
            <span className="text-zinc-500">Loading balance…</span>
          ) : (
            <span className="font-bold text-zinc-100">
              {balance.toLocaleString()} coins
            </span>
          )}
        </div>

        <label
          htmlFor="bet-amount-input"
          className="mt-5 mb-1 block text-xs font-semibold uppercase tracking-wide text-zinc-500"
        >
          Coins to wager
        </label>
        <input
          id="bet-amount-input"
          type="number"
          min="1"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          disabled={submitting}
          className="w-full rounded-lg border border-zinc-700 bg-zinc-800 px-3 py-2 text-sm text-zinc-100 outline-none transition focus:border-violet-500 focus:ring-2 focus:ring-violet-500/20 disabled:opacity-50"
        />

        {insufficient && (
          <div className="mt-2 rounded-lg border border-red-800 bg-red-950 px-3 py-2 text-xs font-semibold text-red-300">
            Not enough coins. You have {(balance ?? 0).toLocaleString()} but are trying to wager {stakeNum.toLocaleString()}.
          </div>
        )}

        {submitError && !insufficient && (
          <div
            role="alert"
            className="mt-2 rounded-lg border border-red-800 bg-red-950 px-3 py-2 text-xs font-semibold text-red-300"
          >
            {submitError}
          </div>
        )}

        <div className="mt-3 rounded-lg bg-zinc-800 p-3 text-sm">
          <div className="flex justify-between text-zinc-400">
            <span>Estimated payout if you win</span>
            <span className="font-bold text-zinc-100">{payoutPreview} coins</span>
          </div>
        </div>

        <div className="mt-5 flex gap-2">
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="flex-1 rounded-lg border border-zinc-700 py-2 text-sm font-semibold text-zinc-300 hover:bg-zinc-800 disabled:opacity-40"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleConfirm}
            disabled={confirmDisabled}
            className="flex-1 rounded-lg bg-violet-600 py-2 text-sm font-extrabold text-white hover:bg-violet-500 disabled:opacity-40"
          >
            {submitting ? "Placing bet…" : "Confirm"}
          </button>
        </div>
      </div>
    </div>
  );
}
