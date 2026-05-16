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

// Modal UX shell that previews a parimutuel bet. Confirm is intentionally
// disabled in this revision because the bet-placement endpoint that it
// will POST to does not yet exist; once that endpoint lands, Confirm
// becomes active, POSTs the stake, and closes the modal on success.
//
// The balance subscription is live regardless: the modal already enforces
// a client-side "not enough coins" warning and gates the Confirm button
// when the wager exceeds the balance. This is a UX preflight check only —
// authoritative enforcement of insufficient balance still happens
// server-side inside the Firestore transaction that performs the debit.
export function BetEntryModal({ market, outcome, onClose }: BetEntryModalProps) {
  const [amount, setAmount] = useState("50");
  const { user } = useAuth();
  const balance = useUserBalance(user?.uid);

  const stakeNum = Number.parseInt(amount, 10);
  const validStake = Number.isFinite(stakeNum) && stakeNum > 0;
  const winPool = outcome ? market.yesPool : market.noPool;
  const totalPool = market.yesPool + market.noPool;
  const payoutPreview = validStake ? previewPayout(stakeNum, winPool, totalPool) : 0;

  const insufficient = balance !== null && validStake && stakeNum > balance;
  const confirmDisabled = balance === null || !validStake || insufficient;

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

        <div className="mt-5 flex items-center justify-between rounded-lg bg-zinc-50 px-3 py-2 text-sm">
          <span className="text-zinc-500">Your balance</span>
          {balance === null ? (
            <span className="text-zinc-400">Loading balance…</span>
          ) : (
            <span className="font-bold text-zinc-900">
              {balance.toLocaleString()} coins
            </span>
          )}
        </div>

        <label
          htmlFor="bet-amount-input"
          className="mt-5 mb-1 block text-xs font-semibold uppercase tracking-wide text-zinc-400"
        >
          Coins to wager
        </label>
        <input
          id="bet-amount-input"
          type="number"
          min="1"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm outline-none focus:border-zinc-900"
        />

        {insufficient && (
          <div className="mt-2 rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-xs font-semibold text-red-800">
            Not enough coins. You have {balance!.toLocaleString()} but tried to wager {stakeNum.toLocaleString()}.
          </div>
        )}

        <div className="mt-3 rounded-lg bg-zinc-50 p-3 text-sm">
          <div className="flex justify-between text-zinc-500">
            <span>Estimated payout if you win</span>
            <span className="font-bold text-zinc-900">{payoutPreview} coins</span>
          </div>
        </div>

        <div className="mt-5 flex gap-2">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 rounded-lg border border-zinc-300 py-2 text-sm font-semibold hover:bg-zinc-50"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={confirmDisabled}
            className="flex-1 rounded-lg bg-zinc-900 py-2 text-sm font-extrabold text-white disabled:opacity-40"
          >
            Confirm
          </button>
        </div>
      </div>
    </div>
  );
}
