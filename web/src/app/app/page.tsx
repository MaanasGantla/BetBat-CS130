"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import {
  doc, onSnapshot, getDoc, setDoc, updateDoc, arrayUnion,
} from "firebase/firestore";
import { db } from "../../lib/firebase";
import { useAuth } from "../../lib/AuthContext";
import type { Group } from "../../lib/types";

type GroupWithId = Group & { id: string };

export default function GroupDashboardPage() {
  const { user } = useAuth();
  const [groups, setGroups] = useState<GroupWithId[]>([]);
  const [loadingGroups, setLoadingGroups] = useState(true);
  const [showModal, setShowModal] = useState(false);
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

    await setDoc(doc(db, "groups", groupId), {
      name,
      inviteCode,
      memberCount: 1,
      openMarketCount: 0,
      created_at: now,
    });
    await setDoc(doc(db, "groups", groupId, "members", user.uid), {
      userId: user.uid,
      role: "owner",
      joined_at: now,
    });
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

  return (
    <div className="relative">
      <div className="mb-4">
        <h1 className="text-2xl font-extrabold">Your groups</h1>
        <p className="mt-1 text-sm text-zinc-500">Pick a group to see its markets</p>
      </div>

      {loadingGroups ? (
        <div className="flex justify-center py-12">
          <div className="h-6 w-6 animate-spin rounded-full border-4 border-zinc-200 border-t-zinc-900" />
        </div>
      ) : groups.length === 0 ? (
        <div className="rounded-xl border border-dashed border-zinc-300 bg-white p-10 text-center">
          <p className="font-semibold text-zinc-700">No groups yet</p>
          <p className="mt-1 text-sm text-zinc-500">Create one or ask a friend for an invite link.</p>
        </div>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {groups.map((g) => (
            <Link
              key={g.id}
              href={`/app/groups/${g.id}`}
              className="rounded-xl border border-zinc-200 bg-white p-4 hover:bg-zinc-50"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="text-base font-bold">{g.name}</div>
                  <div className="mt-1 text-sm text-zinc-500">
                    {g.memberCount} {g.memberCount === 1 ? "member" : "members"} · {g.openMarketCount} open
                  </div>
                </div>
                <div className="rounded-full bg-zinc-900 px-2 py-1 text-xs font-semibold text-white">
                  {g.openMarketCount > 0 ? "Active" : "Quiet"}
                </div>
              </div>
            </Link>
          ))}
        </div>
      )}

      <button
        onClick={() => setShowModal(true)}
        className="fixed bottom-6 right-6 rounded-full bg-zinc-900 px-5 py-3 text-sm font-extrabold text-white shadow-lg hover:bg-zinc-700"
      >
        + New Group
      </button>

      {showModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          onClick={(e) => { if (e.target === e.currentTarget) closeModal(); }}
        >
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
            {inviteLink ? (
              <>
                <h2 className="text-lg font-extrabold">Group created!</h2>
                <p className="mt-1 text-sm text-zinc-500">Share this link to invite friends.</p>
                <div className="mt-4 flex items-center gap-2 rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2">
                  <span className="flex-1 truncate font-mono text-sm">{inviteLink}</span>
                  <button
                    onClick={() => handleCopy(inviteLink)}
                    className="shrink-0 rounded-md bg-zinc-900 px-2 py-1 text-xs font-semibold text-white"
                  >
                    {copied ? "Copied!" : "Copy"}
                  </button>
                </div>
                <button
                  onClick={closeModal}
                  className="mt-4 w-full rounded-lg bg-zinc-100 py-2 text-sm font-semibold hover:bg-zinc-200"
                >
                  Done
                </button>
              </>
            ) : (
              <>
                <h2 className="text-lg font-extrabold">New group</h2>
                <input
                  className="mt-4 w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm outline-none focus:border-zinc-900"
                  placeholder='Group name (e.g. "Roommates")'
                  value={groupName}
                  onChange={(e) => setGroupName(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && handleCreateGroup()}
                  autoFocus
                />
                <div className="mt-4 flex gap-2">
                  <button
                    onClick={closeModal}
                    className="flex-1 rounded-lg border border-zinc-300 py-2 text-sm font-semibold hover:bg-zinc-50"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={handleCreateGroup}
                    disabled={!groupName.trim() || creating}
                    className="flex-1 rounded-lg bg-zinc-900 py-2 text-sm font-extrabold text-white disabled:opacity-40"
                  >
                    {creating ? "Creating…" : "Create"}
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
