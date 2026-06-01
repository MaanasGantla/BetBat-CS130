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
  winRate: number; 
  accuracy: number; 
  currentStreak: number;
  marketsParticipated: number;
  rankDelta: "UP" | "DOWN" | "SAME";
}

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
          headers: token ? { Authorization: `Bearer ${token}` } : undefined
        });
        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          throw new Error(err.error || "Failed to load stats");
        }
        const data = await res.json();
        if (!cancelled) setStats(data.stats);
      } catch (err: unknown) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Failed to load stats");
        }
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
        <div className="h-6 w-6 animate-spin rounded-full border-4 border-zinc-200 border-t-zinc-900" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-xl border border-red-200 bg-red-50 p-6 text-red-700">
        <p className="font-bold">Error loading stats</p>
        <p className="text-sm">{error}</p>
      </div>
    );
  }

  const myStats = stats.find(s => s.userId === user?.uid);

  return (
    <div>
      <h1 className="mb-6 text-2xl font-extrabold">Group Statistics</h1>

      <div className="mb-6 flex gap-2 border-b border-zinc-200 pb-px">
        <button
          onClick={() => setActiveTab("MY_STATS")}
          className={`border-b-2 px-4 py-2 text-sm font-bold ${
            activeTab === "MY_STATS"
              ? "border-zinc-900 text-zinc-900"
              : "border-transparent text-zinc-500 hover:text-zinc-700"
          }`}
        >
          My Stats
        </button>
        <button
          onClick={() => setActiveTab("LEADERBOARD")}
          className={`border-b-2 px-4 py-2 text-sm font-bold ${
            activeTab === "LEADERBOARD"
              ? "border-zinc-900 text-zinc-900"
              : "border-transparent text-zinc-500 hover:text-zinc-700"
          }`}
        >
          Leaderboard
        </button>
      </div>

      {activeTab === "MY_STATS" && (
        <div className="animate-in fade-in slide-in-from-bottom-2 duration-300">
          {!myStats ? (
            <div className="rounded-xl bg-white p-8 text-center text-zinc-500 shadow-sm border border-zinc-200">
              No stats available yet. Place some bets to get started!
            </div>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <StatCard label="Total Coins Won" value={`${myStats.totalWon}`} color="text-emerald-600" />
              <StatCard label="Total Coins Lost" value={`${myStats.totalLost}`} color="text-red-600" />
              <StatCard label="Net Profit" value={`${myStats.lifetimeEarnings > 0 ? "+" : ""}${myStats.lifetimeEarnings}`} color={myStats.lifetimeEarnings > 0 ? "text-emerald-600" : myStats.lifetimeEarnings < 0 ? "text-red-600" : ""} />
              <StatCard label="Win Rate (ROI)" value={`${myStats.winRate}%`} />
              <StatCard label="Accuracy (Count)" value={`${myStats.accuracy}%`} />
              <StatCard 
                label="Current Streak" 
                value={`${Math.abs(myStats.currentStreak)} ${myStats.currentStreak > 0 ? "Wins" : myStats.currentStreak < 0 ? "Losses" : "None"}`} 
                color={myStats.currentStreak > 0 ? "text-amber-500" : myStats.currentStreak < 0 ? "text-zinc-500" : ""}
              />
              <StatCard label="Markets Participated" value={`${myStats.marketsParticipated}`} />
            </div>
          )}
        </div>
      )}

      {activeTab === "LEADERBOARD" && (
        <div className="animate-in fade-in slide-in-from-bottom-2 duration-300 rounded-xl border border-zinc-200 bg-white overflow-hidden shadow-sm">
          <table className="w-full text-left text-sm">
            <thead className="bg-zinc-50 text-xs font-semibold uppercase text-zinc-500">
              <tr>
                <th className="px-6 py-4">Rank</th>
                <th className="px-6 py-4">User</th>
                <th className="px-6 py-4 text-right">Earnings</th>
                <th className="px-6 py-4 text-right">Win Rate</th>
                <th className="px-6 py-4 text-right">Accuracy</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-200">
              {stats.map((stat, idx) => (
                <tr 
                  key={stat.userId} 
                  className={`transition-colors hover:bg-zinc-50 ${stat.userId === user?.uid ? "bg-amber-50/50" : ""}`}
                >
                  <td className="px-6 py-4 font-mono font-bold text-zinc-500">
                    <div className="flex items-center gap-2">
                      <span className="w-4">#{idx + 1}</span>
                      {stat.rankDelta === "UP" && <span className="text-emerald-500" title="Rank up">↑</span>}
                      {stat.rankDelta === "DOWN" && <span className="text-red-500" title="Rank down">↓</span>}
                      {stat.rankDelta === "SAME" && <span className="text-zinc-300 text-xs" title="No change">—</span>}
                    </div>
                  </td>
                  <td className="px-6 py-4 font-semibold text-zinc-900">
                    <div className="flex items-center gap-3">
                      {stat.avatarUrl ? (
                        <img src={stat.avatarUrl} alt="" className="h-8 w-8 rounded-full bg-zinc-100" />
                      ) : (
                        <div className="flex h-8 w-8 items-center justify-center rounded-full bg-zinc-200 text-xs font-bold text-zinc-600">
                          {stat.username.charAt(0).toUpperCase()}
                        </div>
                      )}
                      <span>{stat.username} {stat.userId === user?.uid && "(You)"}</span>
                    </div>
                  </td>
                  <td className="px-6 py-4 text-right font-mono font-bold">
                    <span className={stat.lifetimeEarnings > 0 ? "text-emerald-600" : stat.lifetimeEarnings < 0 ? "text-red-600" : "text-zinc-600"}>
                      {stat.lifetimeEarnings > 0 ? "+" : ""}{stat.lifetimeEarnings.toLocaleString()}
                    </span>
                  </td>
                  <td className="px-6 py-4 text-right font-mono font-semibold text-zinc-600">
                    {stat.winRate}%
                  </td>
                  <td className="px-6 py-4 text-right font-mono font-semibold text-zinc-600">
                    {stat.accuracy}%
                  </td>
                </tr>
              ))}
              {stats.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-6 py-12 text-center text-zinc-500">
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

function StatCard({ label, value, color }: { label: string; value: string; color?: string }) {
  return (
    <div className="rounded-xl border border-zinc-200 bg-white p-5 shadow-sm transition-shadow hover:shadow-md">
      <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-zinc-500">
        {label}
      </div>
      <div className={`text-2xl font-black ${color || "text-zinc-900"}`}>
        {value}
      </div>
    </div>
  );
}
