// Daily per-user rate limit, Firestore-backed.
//
// Pattern: each rate-limited action stores two fields on the user doc:
//   ${action}Date  — UTC YYYY-MM-DD string of the most recent counted day
//   ${action}Count — count for that day
//
// On every check we either reset (date changed) or increment, and return
// whether the action is allowed.
//
// The pure decision logic (todayKey + decide) is exported separately so
// it can be unit-tested without an emulator.

import { Transaction } from "firebase-admin/firestore";
import type { DocumentReference } from "firebase-admin/firestore";

export type RateLimitDecision =
  | { allowed: true; nextCount: number; nextDate: string }
  | { allowed: false; count: number; limit: number };

export function todayKey(now: Date = new Date()): string {
  // UTC YYYY-MM-DD. Stable across server regions and DST changes.
  return now.toISOString().slice(0, 10);
}

// Pure decision given current persisted state + today's key + the limit.
//   If the date changed, today's count resets to 1 (this call counts as 1).
//   If the date matches and count < limit, increment.
//   If the date matches and count >= limit, deny.
export function decide(
  currentDate: string | undefined,
  currentCount: number | undefined,
  today: string,
  limit: number,
): RateLimitDecision {
  const sameDay = currentDate === today;
  const count = sameDay ? (currentCount ?? 0) : 0;

  if (count >= limit) {
    return { allowed: false, count, limit };
  }
  return { allowed: true, nextCount: count + 1, nextDate: today };
}

// Per-action field name helpers. Keep field names short and predictable.
export function dateField(action: string): string {
  return `${action}Date`;
}
export function countField(action: string): string {
  return `${action}Count`;
}

// Reads + writes the rate-limit fields atomically inside a Firestore
// transaction. Returns whether the action is allowed.
//
// On allowed=true the caller can proceed; the count has already been
// incremented as part of the same transaction.
export async function checkAndIncrementRateLimit(params: {
  tx: Transaction;
  userRef: DocumentReference;
  action: string;
  limit: number;
  now?: Date;
}): Promise<RateLimitDecision> {
  const { tx, userRef, action, limit, now } = params;
  const today = todayKey(now);

  const snap = await tx.get(userRef);
  const data = snap.data() ?? {};
  const decision = decide(
    data[dateField(action)] as string | undefined,
    data[countField(action)] as number | undefined,
    today,
    limit,
  );

  if (decision.allowed) {
    tx.update(userRef, {
      [dateField(action)]: decision.nextDate,
      [countField(action)]: decision.nextCount,
    });
  }
  return decision;
}
