"use client";

import { useState, useEffect } from "react";
import { useParams } from "next/navigation";
import { useAuth } from "@/lib/AuthContext";
import { auth } from "@/lib/firebase";

interface UserStats {
  userId: string;
  username: string;
  avatarUrl: string;
  lifetimeEarnings: number;
  totalWon: number;
  totalLost: number;
  roi: number;
  accuracy: number;
  currentStreak: number;
  marketsParticipated: number;
  rankDelta: "UP" | "DOWN" | "SAME";
}

const MEDALS = ["🥇", "🥈", "🥉"];

export default function GroupStatsPage() {
  const { id } = useParams<{ id: string }>();
  const { user } = useAuth();

  const [stats, setStats] = useState<UserStats[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [activeTab, setActiveTab] = useState<"MY_STATS" | "LEADERBOARD">("MY_STATS");

  useEffect(() => {
    let cancelled = false;
    async function fetchStats() {
      if (!user) return;
      try {
        const token = await auth.currentUser?.getIdToken();
        const res = await fetch(`/api/v1/groups/${id}/stats`, {
          headers: token ? { Authorization: `Bearer ${token}` } : undefined,
        });
        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          throw new Error((err as { error?: string }).error || "Failed to load stats");
        }
        const data = await res.json();
        if (!cancelled) setStats(data.stats);
      } catch (err: unknown) {
        if (!cancelled) setError(err instanceof Error ? err.message : "Failed to load stats");
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    fetchStats();
    return () => { cancelled = true; };
  }, [id, user]);

  if (loading) {
    return (
      <div className="flex justify-center py-12">
        <div className="h-6 w-6 animate-spin rounded-full border-4 border-zinc-700 border-t-violet-500" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-xl border border-red-900 bg-red-950/40 p-6 text-red-400">
        <p className="font-bold">Error loading stats</p>
        <p className="text-sm">{error}</p>
      </div>
    );
  }

  const myStats = stats.find((s) => s.userId === user?.uid);

  return (
    <div>
      <h1 className="mb-6 text-2xl font-extrabold text-white">Group Statistics</h1>

      <div className="mb-6 flex gap-6 border-b border-zinc-800">
        {(["MY_STATS", "LEADERBOARD"] as const).map((tab) => (
          <button
            key={tab}
            onClick={() => setActiveTab(tab)}
            className={[
              "border-b-2 pb-3 pt-1 text-sm font-semibold transition-colors",
              activeTab === tab
                ? "border-violet-600 text-violet-400"
                : "border-transparent text-zinc-500 hover:text-zinc-100",
            ].join(" ")}
          >
            {tab === "MY_STATS" ? "My Stats" : "Leaderboard"}
          </button>
        ))}
      </div>

      {activeTab === "MY_STATS" && (
        <div className="animate-in fade-in slide-in-from-bottom-2 duration-300">
          {!myStats ? (
            <div className="rounded-xl border border-dashed border-zinc-700 bg-zinc-900 p-8 text-center text-zinc-400">
              No stats available yet. Place some bets to get started!
            </div>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <StatCard label="Total Coins Won" value={`✦ ${myStats.totalWon}`} accent="emerald" />
              <StatCard label="Total Coins Lost" value={`✦ ${myStats.totalLost}`} accent="rose" />
              <StatCard
                label="Net Profit"
                value={`${myStats.lifetimeEarnings >= 0 ? "+" : ""}${myStats.lifetimeEarnings}`}
                accent={myStats.lifetimeEarnings >= 0 ? "emerald" : "rose"}
              />
              <StatCard label="ROI" value={`${myStats.roi}%`} accent="zinc" />
              <StatCard label="Accuracy" value={`${myStats.accuracy}%`} accent="zinc" />
              <StatCard
                label="Current Streak"
                value={`${Math.abs(myStats.currentStreak)} ${myStats.currentStreak > 0 ? "wins 🔥" : myStats.currentStreak < 0 ? "losses" : "—"}`}
                accent={myStats.currentStreak > 0 ? "amber" : "zinc"}
              />
              <StatCard label="Markets Played" value={`${myStats.marketsParticipated}`} accent="zinc" />
            </div>
          )}
        </div>
      )}

      {activeTab === "LEADERBOARD" && (
        <div className="animate-in fade-in slide-in-from-bottom-2 duration-300 overflow-hidden rounded-xl border border-zinc-800 bg-zinc-900">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-zinc-800 text-left text-xs font-semibold uppercase tracking-wide text-zinc-500">
                <th className="px-4 py-3">#</th>
                <th className="px-4 py-3">Player</th>
                <th className="px-4 py-3 text-right">Trend</th>
                <th className="px-4 py-3 text-right">Earnings</th>
                <th className="hidden px-4 py-3 text-right sm:table-cell">Accuracy</th>
              </tr>
            </thead>
            <tbody>
              {stats.map((stat, idx) => (
                <tr
                  key={stat.userId}
                  className={[
                    "border-b border-zinc-800 last:border-0",
                    stat.userId === user?.uid ? "bg-zinc-800/50" : "",
                  ].join(" ")}
                >
                  <td className="px-4 py-3 font-bold text-zinc-500">
                    {MEDALS[idx] ?? `#${idx + 1}`}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2">
                      {stat.avatarUrl ? (
                        <img src={stat.avatarUrl} alt="" className="h-7 w-7 rounded-full" referrerPolicy="no-referrer" />
                      ) : (
                        <div className="flex h-7 w-7 items-center justify-center rounded-full bg-zinc-700 text-xs font-bold text-zinc-300">
                          {stat.username.charAt(0).toUpperCase()}
                        </div>
                      )}
                      <span className={["text-zinc-200", stat.userId === user?.uid ? "font-bold" : ""].join(" ")}>
                        {stat.username}
                      </span>
                      {stat.userId === user?.uid && (
                        <span className="rounded-full bg-violet-600 px-1.5 py-0.5 text-[10px] font-bold text-white">you</span>
                      )}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-right">
                    {stat.rankDelta === "UP" && <span className="text-xs font-semibold text-emerald-400">↑</span>}
                    {stat.rankDelta === "DOWN" && <span className="text-xs font-semibold text-rose-400">↓</span>}
                    {stat.rankDelta === "SAME" && <span className="text-xs text-zinc-600">—</span>}
                  </td>
                  <td className="px-4 py-3 text-right font-bold text-emerald-400">
                    {stat.lifetimeEarnings > 0 ? "+" : ""}{stat.lifetimeEarnings.toLocaleString()}
                  </td>
                  <td className="hidden px-4 py-3 text-right text-zinc-400 sm:table-cell">
                    {stat.accuracy}%
                  </td>
                </tr>
              ))}
              {stats.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-4 py-12 text-center text-zinc-500">
                    No members have placed any bets yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function StatCard({
  label,
  value,
  accent = "zinc",
}: {
  label: string;
  value: string;
  accent?: "zinc" | "emerald" | "rose" | "amber";
}) {
  const accentClass = {
    zinc: "border-l-zinc-600",
    emerald: "border-l-emerald-500",
    rose: "border-l-rose-500",
    amber: "border-l-amber-500",
  }[accent];

  return (
    <div className={`rounded-xl border border-zinc-800 border-l-4 bg-zinc-900 p-4 ${accentClass}`}>
      <div className="text-xs font-semibold uppercase tracking-wide text-zinc-500">{label}</div>
      <div className="mt-1 text-xl font-extrabold text-zinc-100">{value}</div>
    </div>
  );
}
