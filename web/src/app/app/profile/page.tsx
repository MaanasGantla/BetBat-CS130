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
        <div className="h-6 w-6 animate-spin rounded-full border-4 border-zinc-700 border-t-violet-500" />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-sm">
      <h1 className="mb-6 text-2xl font-extrabold text-white">Profile</h1>

      <div className="rounded-xl border border-zinc-800 bg-zinc-900 p-6">
        <div className="flex items-center gap-4">
          {user.photoURL ? (
            <img
              src={user.photoURL}
              alt={profile.username}
              className="h-16 w-16 rounded-full"
              referrerPolicy="no-referrer"
            />
          ) : (
            <div className="flex h-16 w-16 items-center justify-center rounded-full bg-violet-700 text-2xl font-bold text-white">
              {profile.username[0].toUpperCase()}
            </div>
          )}
          <div>
            <div className="text-lg font-extrabold text-white">{profile.username}</div>
            <div className="text-sm text-zinc-400">{user.email}</div>
          </div>
        </div>

        <div className="mt-6 rounded-xl border border-violet-900 bg-violet-950 px-4 py-3">
          <div className="text-xs font-semibold uppercase tracking-wide text-violet-400">
            Coin balance
          </div>
          <div className="mt-1 text-2xl font-extrabold text-violet-100">
            ✦ {profile.balance.toLocaleString()}
          </div>
        </div>
      </div>
    </div>
  );
}
