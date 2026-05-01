"use client";

import { useEffect, useState } from "react";
import { doc, onSnapshot } from "firebase/firestore";
import { useAuth } from "../../../lib/AuthContext";
import { db } from "../../../lib/firebase";
import type { User } from "../../../lib/types";

export default function ProfilePage() {
  const { user } = useAuth();
  const [profile, setProfile] = useState<User | null>(null);

  useEffect(() => {
    if (!user) return;
    const unsub = onSnapshot(doc(db, "users", user.uid), (snap) => {
      if (snap.exists()) setProfile(snap.data() as User);
    });
    return unsub;
  }, [user]);

  if (!user || !profile) {
    return (
      <div className="flex justify-center py-12">
        <div className="h-6 w-6 animate-spin rounded-full border-4 border-zinc-200 border-t-zinc-900" />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-sm">
      <h1 className="mb-6 text-2xl font-extrabold">Profile</h1>

      <div className="rounded-xl border border-zinc-200 bg-white p-6">
        <div className="flex items-center gap-4">
          {user.photoURL ? (
            <img
              src={user.photoURL}
              alt={profile.username}
              className="h-16 w-16 rounded-full"
              referrerPolicy="no-referrer"
            />
          ) : (
            <div className="flex h-16 w-16 items-center justify-center rounded-full bg-zinc-200 text-2xl font-bold text-zinc-600">
              {profile.username[0].toUpperCase()}
            </div>
          )}
          <div>
            <div className="text-lg font-extrabold">{profile.username}</div>
            <div className="text-sm text-zinc-500">{user.email}</div>
          </div>
        </div>

        <div className="mt-6 rounded-lg bg-zinc-50 px-4 py-3">
          <div className="text-xs font-semibold uppercase tracking-wide text-zinc-400">
            Coin balance
          </div>
          <div className="mt-1 text-2xl font-extrabold">
            {profile.balance.toLocaleString()}
          </div>
        </div>
      </div>
    </div>
  );
}
