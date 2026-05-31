"use client";

import { useEffect, useState } from "react";
import { doc, onSnapshot } from "firebase/firestore";
import { db } from "./firebase";

// Subscribes to the signed-in user's coin balance via Firestore onSnapshot
// and returns the latest value. Returns `null` while the first snapshot is
// in flight, while the user is signed out, or right after a uid transition
// (until the new subscription's first snapshot arrives). Treats a missing
// `balance` field as 0, since AuthContext always writes one on first sign-in
// — a missing field means the doc shape drifted, and 0 is a safer default
// than null for downstream "is this enough coins?" checks.
//
// Pre: `uid` is the Firebase Auth UID of the current user, or null/undefined
// when unauthenticated.
// Post: the returned number reflects the latest server-acknowledged balance,
// or null when no subscription is active.
//
// Designed to be called from any client component that needs the current
// balance (header badge, bet entry modal, etc.). Multiple concurrent
// callers each create their own Firestore listener; that overhead is
// negligible at our scale and avoids the need for a shared global cache.
export function useUserBalance(uid: string | null | undefined): number | null {
  const [balance, setBalance] = useState<number | null>(null);
  const [trackedUid, setTrackedUid] = useState<string | null | undefined>(uid);

  // Reset balance during render when uid changes, per the React "reset state
  // on prop change" pattern. Doing this during render rather than in an
  // effect keeps a stale balance from flashing for the previous user.
  if (uid !== trackedUid) {
    setTrackedUid(uid);
    setBalance(null);
  }

  useEffect(() => {
    if (!uid) return;

    const unsub = onSnapshot(doc(db, "users", uid), (snap) => {
      if (!snap.exists()) return;
      const data = snap.data() as { balance?: number } | undefined;
      setBalance(data?.balance ?? 0);
    });

    return unsub;
  }, [uid]);

  return balance;
}
