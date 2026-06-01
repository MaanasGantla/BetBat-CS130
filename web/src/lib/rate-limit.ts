import { getAdminDb } from "./firebase-admin";
import { FieldValue } from "firebase-admin/firestore";

/**
 * Checks and increments a per-user daily counter atomically.
 * Returns false if the user has already hit maxPerDay for today.
 *
 * Documents live at rateLimits/{uid}_{YYYY-MM-DD}_{key} and are
 * written only by the Admin SDK — client access is denied in firestore.rules.
 */
export async function checkRateLimit(
  userId: string,
  key: string,
  maxPerDay: number,
): Promise<boolean> {
  const db = getAdminDb();
  const today = new Date().toISOString().slice(0, 10); // YYYY-MM-DD UTC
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
