"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import {
  doc, getDoc, setDoc, updateDoc, arrayUnion, increment,
} from "firebase/firestore";
import { db } from "../../../lib/firebase";
import { useAuth } from "../../../lib/AuthContext";
import type { Invite } from "../../../lib/types";

type JoinState = "loading" | "found" | "not-found" | "already-member" | "joining" | "done" | "error";

export default function JoinPage() {
  const { code } = useParams<{ code: string }>();
  const { user, loading: authLoading, signInWithGoogle } = useAuth();
  const router = useRouter();
  const [state, setState] = useState<JoinState>("loading");
  const [invite, setInvite] = useState<Invite | null>(null);

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      // Show the sign-in prompt without querying invites. Suppressed lint:
      // restructuring the state derivation to render-time would require
      // refactoring every state-dependent JSX branch below.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setState("found");
      return;
    }
    let cancelled = false;
    async function lookupInvite() {
      setState("loading");
      const snap = await getDoc(doc(db, "invites", code.toUpperCase()));
      if (cancelled) return;
      if (!snap.exists()) {
        setState("not-found");
        return;
      }
      const data = snap.data() as Invite;
      setInvite(data);

      const memberSnap = await getDoc(doc(db, "groups", data.groupId, "members", user!.uid));
      if (cancelled) return;
      if (memberSnap.exists()) {
        setState("already-member");
        return;
      }
      setState("found");
    }
    lookupInvite();
    return () => {
      cancelled = true;
    };
  }, [user, authLoading, code]);

  async function handleJoin() {
    if (!user || !invite) return;
    setState("joining");
    try {
      const now = new Date();
      await setDoc(doc(db, "groups", invite.groupId, "members", user.uid), {
        userId: user.uid,
        role: "member",
        joined_at: now,
      });
      await Promise.all([
        updateDoc(doc(db, "users", user.uid), { groupIds: arrayUnion(invite.groupId) }),
        updateDoc(doc(db, "groups", invite.groupId), { memberCount: increment(1) }),
      ]);
      setState("done");
      setTimeout(() => router.push(`/app/groups/${invite.groupId}`), 800);
    } catch {
      setState("error");
    }
  }

  if (authLoading || state === "loading") {
    return (
      <main className="flex min-h-screen items-center justify-center bg-zinc-950">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-zinc-700 border-t-violet-400" />
      </main>
    );
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-sm flex-col items-center justify-center bg-zinc-950 px-6 py-12">
      <div className="w-full rounded-2xl border border-zinc-800 bg-zinc-900 p-8 text-center shadow-xl">
        {!user && (
          <>
            <div className="mb-4 text-5xl">🦇</div>
            <h1 className="text-xl font-extrabold text-white">You&apos;ve been invited to BetBat</h1>
            <p className="mt-2 text-sm text-zinc-400">
              Sign in to join this group and start predicting with your friends.
            </p>
            <button
              onClick={signInWithGoogle}
              className="mt-6 w-full rounded-lg bg-violet-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-violet-500"
            >
              Continue with Google
            </button>
          </>
        )}

        {user && state === "not-found" && (
          <>
            <h1 className="text-xl font-extrabold text-white">Invalid invite link</h1>
            <p className="mt-2 text-sm text-zinc-400">
              This link doesn&apos;t exist or may have expired.
            </p>
          </>
        )}

        {user && state === "already-member" && invite && (
          <>
            <h1 className="text-xl font-extrabold text-white">Already a member</h1>
            <p className="mt-2 text-sm text-zinc-400">
              You&apos;re already in <span className="font-semibold">{invite.groupName}</span>.
            </p>
            <button
              onClick={() => router.push(`/app/groups/${invite.groupId}`)}
              className="mt-6 w-full rounded-lg bg-violet-600 py-2.5 text-sm font-semibold text-white hover:bg-violet-500"
            >
              Go to group
            </button>
          </>
        )}

        {user && state === "found" && invite && (
          <>
            <h1 className="text-xl font-extrabold text-white">Join {invite.groupName}</h1>
            <p className="mt-2 text-sm text-zinc-400">
              You&apos;ve been invited to join this group on BetBat.
            </p>
            <button
              onClick={handleJoin}
              className="mt-6 w-full rounded-lg bg-violet-600 py-2.5 text-sm font-semibold text-white hover:bg-violet-500"
            >
              Join group
            </button>
          </>
        )}

        {user && state === "joining" && (
          <div className="flex flex-col items-center gap-3">
            <div className="h-8 w-8 animate-spin rounded-full border-4 border-zinc-700 border-t-violet-400" />
            <p className="text-sm text-zinc-400">Joining…</p>
          </div>
        )}

        {user && state === "done" && invite && (
          <>
            <h1 className="text-xl font-extrabold text-white">Joined {invite.groupName}!</h1>
            <p className="mt-2 text-sm text-zinc-400">Redirecting to your group…</p>
          </>
        )}

        {user && state === "error" && (
          <>
            <h1 className="text-xl font-extrabold text-white">Something went wrong</h1>
            <p className="mt-2 text-sm text-zinc-400">Please try again or ask for a new link.</p>
            <button
              onClick={handleJoin}
              className="mt-6 w-full rounded-lg bg-violet-600 py-2.5 text-sm font-semibold text-white hover:bg-violet-500"
            >
              Try again
            </button>
          </>
        )}
      </div>
    </main>
  );
}
