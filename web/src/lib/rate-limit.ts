import { FieldValue, Transaction } from "firebase-admin/firestore";
import type { DocumentReference } from "firebase-admin/firestore";
import { getAdminDb } from "./firebase-admin";

export async function checkRateLimit(
  userId: string,
  key: string,
  maxPerDay: number,
): Promise<boolean> {
  const db = getAdminDb();
  const today = new Date().toISOString().slice(0, 10);
  const ref = db.collection("rateLimits").doc(`${userId}_${today}_${key}`);
  let allowed = false;
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const count: number = snap.exists ? ((snap.data()?.count as number) ?? 0) : 0;
    if (count >= maxPerDay) return;
    allowed = true;
    if (snap.exists) {
      tx.update(ref, { count: FieldValue.increment(1) });
    } else {
      tx.set(ref, { count: 1 });
    }
  });
  return allowed;
}

export type RateLimitDecision =
  | { allowed: true; nextCount: number; nextDate: string }
  | { allowed: false; count: number; limit: number };

export function todayKey(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}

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

export function dateField(action: string): string {
  return `${action}Date`;
}
export function countField(action: string): string {
  return `${action}Count`;
}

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
