"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  doc, onSnapshot, getDoc, setDoc, updateDoc, arrayUnion,
} from "firebase/firestore";
import { db } from "../../lib/firebase";
import { useAuth } from "../../lib/AuthContext";
import type { Group } from "../../lib/types";

type GroupWithId = Group & { id: string };

const MOCK_GROUPS = [
  { initials: "TB", name: "The Bat Pack", members: 8, rank: "1st", up: true },
  { initials: "WW", name: "Weekend Warriors", members: 12, rank: "2nd", up: false },
  { initials: "PC", name: "Parlay Chefs", members: 5, rank: "3rd", up: false },
];

export default function GroupDashboardPage() {
  const { user } = useAuth();
  const router = useRouter();
  const [groups, setGroups] = useState<GroupWithId[]>([]);
  const [loadingGroups, setLoadingGroups] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [showJoinInput, setShowJoinInput] = useState(false);
  const [joinCode, setJoinCode] = useState("");
  const [groupName, setGroupName] = useState("");
  const [creating, setCreating] = useState(false);
  const [inviteLink, setInviteLink] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!user) return;
    const unsub = onSnapshot(doc(db, "users", user.uid), async (snap) => {
      const groupIds: string[] = snap.data()?.groupIds ?? [];
      if (groupIds.length === 0) {
        setGroups([]);
        setLoadingGroups(false);
        return;
      }
      const docs = await Promise.all(groupIds.map((id) => getDoc(doc(db, "groups", id))));
      setGroups(docs.filter((d) => d.exists()).map((d) => ({ id: d.id, ...d.data() } as GroupWithId)));
      setLoadingGroups(false);
    });
    return unsub;
  }, [user]);

  async function handleCreateGroup() {
    if (!user || !groupName.trim() || creating) return;
    setCreating(true);
    const groupId = crypto.randomUUID();
    const inviteCode = crypto.randomUUID().slice(0, 8).toUpperCase();
    const now = new Date();
    const name = groupName.trim();
    await setDoc(doc(db, "groups", groupId), { name, inviteCode, memberCount: 1, openMarketCount: 0, created_at: now });
    await setDoc(doc(db, "groups", groupId, "members", user.uid), { userId: user.uid, role: "owner", joined_at: now });
    await setDoc(doc(db, "invites", inviteCode), { groupId, groupName: name });
    await updateDoc(doc(db, "users", user.uid), { groupIds: arrayUnion(groupId) });
    setInviteLink(`${window.location.origin}/join/${inviteCode}`);
    setGroupName("");
    setCreating(false);
  }

  async function handleCopy(link: string) {
    await navigator.clipboard.writeText(link);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  function closeModal() {
    setShowModal(false);
    setInviteLink(null);
    setGroupName("");
    setCopied(false);
  }

  function handleJoinSubmit() {
    const code = joinCode.trim().toUpperCase();
    if (code) router.push(`/join/${code}`);
  }

  return (
    <div className="relative">
      <div className="mb-8">
        <h1 className="text-3xl font-extrabold text-white">Your groups</h1>
        <p className="mt-2 text-sm text-zinc-400">
          Create or join a group to compete, share picks, and track results together.
        </p>
      </div>

      {loadingGroups ? (
        <div className="mb-6 grid gap-3 md:grid-cols-2">
          {[1, 2].map((i) => (
            <div key={i} className="rounded-xl border border-zinc-800 bg-zinc-900 p-5">
              <div className="flex items-start justify-between gap-3">
                <div className="flex-1 space-y-2">
                  <div className="h-5 w-2/3 animate-pulse rounded bg-zinc-800" />
                  <div className="h-3 w-1/2 animate-pulse rounded bg-zinc-800" />
                </div>
                <div className="h-6 w-16 animate-pulse rounded-full bg-zinc-800" />
              </div>
            </div>
          ))}
        </div>
      ) : groups.length === 0 ? (
        <div className="mb-6 grid gap-4 lg:grid-cols-2">
          {/* Left: empty state */}
          <div className="rounded-2xl border border-zinc-800 bg-zinc-900 p-8">
            <div className="flex flex-col items-center text-center">
              <div className="mb-5 flex h-24 w-24 items-center justify-center rounded-full bg-violet-900/40 text-4xl">
                👥
              </div>
              <h2 className="text-xl font-bold text-white">No groups yet</h2>
              <p className="mt-2 text-sm text-zinc-400">
                Groups make betting more fun.<br />Create one or join one to get started.
              </p>

              {showJoinInput ? (
                <div className="mt-6 w-full">
                  <div className="flex gap-2">
                    <input
                      autoFocus
                      value={joinCode}
                      onChange={(e) => setJoinCode(e.target.value)}
                      onKeyDown={(e) => e.key === "Enter" && handleJoinSubmit()}
                      placeholder="Enter invite code"
                      className="flex-1 rounded-xl border border-zinc-700 bg-zinc-800 px-4 py-2.5 text-sm text-white placeholder:text-zinc-500 outline-none focus:border-violet-500 focus:ring-2 focus:ring-violet-500/20"
                    />
                    <button
                      onClick={handleJoinSubmit}
                      disabled={!joinCode.trim()}
                      className="rounded-xl bg-violet-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-violet-500 disabled:opacity-40"
                    >
                      Go
                    </button>
                  </div>
                  <button
                    onClick={() => { setShowJoinInput(false); setJoinCode(""); }}
                    className="mt-2 text-xs text-zinc-500 hover:text-zinc-300"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <div className="mt-6 flex flex-wrap justify-center gap-3">
                  <button
                    onClick={() => setShowModal(true)}
                    className="rounded-xl bg-violet-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-violet-500"
                  >
                    Create group
                  </button>
                  <button
                    onClick={() => setShowJoinInput(true)}
                    className="flex items-center gap-2 rounded-xl border border-zinc-700 px-5 py-2.5 text-sm font-semibold text-zinc-300 hover:border-zinc-500 hover:text-white"
                  >
                    🔗 Join with invite code
                  </button>
                </div>
              )}

              <p className="mt-5 text-xs text-zinc-600">🔒 Invite links are private and secure.</p>
            </div>
          </div>

          {/* Right: preview */}
          <div className="rounded-2xl border border-zinc-800 bg-zinc-900 p-6">
            <p className="mb-4 text-xs font-semibold uppercase tracking-widest text-zinc-500">
              What groups look like
            </p>
            <div className="flex flex-col gap-2">
              {MOCK_GROUPS.map((g) => (
                <div key={g.name} className="flex items-center gap-3 rounded-xl bg-zinc-800/60 px-4 py-3">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-violet-700 text-xs font-bold text-white">
                    {g.initials}
                  </div>
                  <div className="flex-1">
                    <div className="text-sm font-semibold text-white">{g.name}</div>
                    <div className="text-xs text-zinc-500">{g.members} members</div>
                  </div>
                  <div className="text-sm font-bold text-violet-400">
                    {g.rank}{g.up ? " ↑" : ""}
                  </div>
                </div>
              ))}
            </div>
            <p className="mt-4 text-xs text-zinc-500">
              Compare picks, climb the leaderboard, and bragging rights.
            </p>
          </div>
        </div>
      ) : (
        <div className="mb-6 grid gap-3 md:grid-cols-2">
          {groups.map((g) => (
            <Link
              key={g.id}
              href={`/app/groups/${g.id}`}
              className="group rounded-xl border border-zinc-800 bg-zinc-900 p-5 transition-all hover:border-violet-800"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="text-lg font-bold text-white transition-colors group-hover:text-violet-400">
                    {g.name}
                  </div>
                  <div className="mt-1.5 flex items-center gap-3 text-xs text-zinc-500">
                    <span>👤 {g.memberCount} {g.memberCount === 1 ? "member" : "members"}</span>
                    <span>📊 {g.openMarketCount} open</span>
                  </div>
                </div>
                <span className={[
                  "shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold",
                  g.openMarketCount > 0 ? "bg-violet-950 text-violet-400" : "bg-zinc-800 text-zinc-500",
                ].join(" ")}>
                  {g.openMarketCount > 0 ? "Active" : "Quiet"}
                </span>
              </div>
            </Link>
          ))}
        </div>
      )}

      <button
        onClick={() => setShowModal(true)}
        className="fixed bottom-6 right-6 flex items-center gap-2 rounded-full bg-violet-600 px-5 py-3 text-sm font-extrabold text-white shadow-lg shadow-violet-900/40 hover:bg-violet-500"
      >
        + New group
      </button>

      {showModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          onClick={(e) => { if (e.target === e.currentTarget) closeModal(); }}
        >
          <div className="w-full max-w-md rounded-2xl border border-zinc-800 bg-zinc-900 p-6 shadow-2xl">
            {inviteLink ? (
              <>
                <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl bg-violet-950 text-xl text-violet-400">✓</div>
                <h2 className="text-lg font-extrabold text-white">Group created!</h2>
                <p className="mt-1 text-sm text-zinc-400">Share this link to invite friends.</p>
                <div className="mt-4 flex items-center gap-2 rounded-xl border border-zinc-700 bg-zinc-800 px-3 py-2.5">
                  <span className="flex-1 truncate font-mono text-xs text-zinc-300">{inviteLink}</span>
                  <button
                    onClick={() => handleCopy(inviteLink)}
                    className="shrink-0 rounded-lg bg-violet-600 px-3 py-1 text-xs font-semibold text-white hover:bg-violet-500"
                  >
                    {copied ? "Copied!" : "Copy"}
                  </button>
                </div>
                <button
                  onClick={closeModal}
                  className="mt-4 w-full rounded-xl bg-zinc-800 py-2.5 text-sm font-semibold text-zinc-200 hover:bg-zinc-700"
                >
                  Done
                </button>
              </>
            ) : (
              <>
                <h2 className="text-lg font-extrabold text-white">New group</h2>
                <p className="mt-0.5 text-sm text-zinc-400">Give your group a name to get started.</p>
                <input
                  className="mt-4 w-full rounded-xl border border-zinc-700 bg-zinc-800 px-4 py-2.5 text-sm text-white outline-none placeholder:text-zinc-500 transition focus:border-violet-500 focus:ring-2 focus:ring-violet-500/20"
                  placeholder='e.g. "Roommates" or "CS 130 squad"'
                  value={groupName}
                  onChange={(e) => setGroupName(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && handleCreateGroup()}
                  autoFocus
                />
                <div className="mt-4 flex gap-2">
                  <button
                    onClick={closeModal}
                    className="flex-1 rounded-xl border border-zinc-700 py-2.5 text-sm font-semibold text-zinc-400 hover:bg-zinc-800"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={handleCreateGroup}
                    disabled={!groupName.trim() || creating}
                    className="flex-1 rounded-xl bg-violet-600 py-2.5 text-sm font-extrabold text-white hover:bg-violet-500 disabled:opacity-40"
                  >
                    {creating ? "Creating…" : "Create group"}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
