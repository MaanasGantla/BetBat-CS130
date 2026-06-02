import { NextResponse, type NextRequest } from "next/server";
import { getAdminDb } from "@/lib/firebase-admin";
import { AuthError, requireAuth } from "@/lib/auth";
import type { Market, Bet, Transaction } from "@/lib/types";

export interface UserStats {
  userId: string;
  username: string;
  avatarUrl: string;
  lifetimeEarnings: number;
  totalWon: number;
  totalLost: number;
  roi: number; // Return on investment = totalWon / totalLost * 100. Can exceed 100%.
  accuracy: number; 
  currentStreak: number;
  marketsParticipated: number;
  rankDelta: "UP" | "DOWN" | "SAME";
}

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  let uid: string;
  try {
    ({ uid } = await requireAuth(req));
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Authentication failed" }, { status: 401 });
  }

  const groupId = (await params).id;
  const db = getAdminDb();

  const memberSnap = await db.collection("groups").doc(groupId).collection("members").doc(uid).get();
  if (!memberSnap.exists) {
    return NextResponse.json({ error: "User is not a member of this group" }, { status: 403 });
  }

  const membersSnap = await db.collection("groups").doc(groupId).collection("members").get();
  const members = membersSnap.docs.map(d => ({ id: d.id, ...d.data() }));

  const userIds = members.map(m => m.id);
  if (userIds.length === 0) {
    return NextResponse.json({ stats: [] });
  }

  const usersSnap = await Promise.all(userIds.map(id => db.collection("users").doc(id).get()));
  const userProfiles = new Map<string, { username: string, avatarUrl: string }>();
  for (const snap of usersSnap) {
    if (snap.exists) {
      const data = snap.data()!;
      userProfiles.set(snap.id, { username: data.username || "Unknown", avatarUrl: data.avatarUrl || "" });
    }
  }

  const statsMap = new Map<string, UserStats>();
  for (const m of members) {
    const profile = userProfiles.get(m.id) || { username: "Unknown", avatarUrl: "" };
    statsMap.set(m.id, {
      userId: m.id,
      username: profile.username,
      avatarUrl: profile.avatarUrl,
      lifetimeEarnings: 0,
      totalWon: 0,
      totalLost: 0,
      roi: 0,
      accuracy: 0,
      currentStreak: 0,
      marketsParticipated: 0,
      rankDelta: "SAME",
    });
  }

  const marketsSnap = await db.collection("markets")
    .where("groupId", "==", groupId)
    .where("status", "in", ["RESOLVED", "DISPUTED"])
    .get();

  const markets = marketsSnap.docs.map(d => ({ id: d.id, ...d.data() } as Market & { id: string }));
  markets.sort((a, b) => a.deadline.toMillis() - b.deadline.toMillis());

  const marketIds = markets.map(m => m.id);

  if (marketIds.length > 0) {
    const chunkedMarketIds = [];
    for (let i = 0; i < marketIds.length; i += 10) {
      chunkedMarketIds.push(marketIds.slice(i, i + 10));
    }

    const bets: (Bet & { id: string })[] = [];
    const transactions: (Transaction & { id: string })[] = [];

    for (const chunk of chunkedMarketIds) {
      const [bSnap, tSnap] = await Promise.all([
        db.collection("bets").where("marketId", "in", chunk).get(),
        db.collection("transactions").where("marketId", "in", chunk).get()
      ]);
      bets.push(...bSnap.docs.map(d => ({ id: d.id, ...d.data() } as Bet & { id: string })));
      transactions.push(...tSnap.docs.map(d => ({ id: d.id, ...d.data() } as Transaction & { id: string })));
    }

    for (const userId of userIds) {
      const stat = statsMap.get(userId);
      if (!stat) continue;

      let totalStakes = 0;
      let totalResolvedBets = 0;
      let correctBets = 0;
      const streakData: boolean[] = [];

      for (const market of markets) {
        const userBets = bets.filter(b => b.userId === userId && b.marketId === market.id);
        if (userBets.length === 0) continue;

        let marketStake = 0;
        let marketCorrectBets = 0;
        for (const b of userBets) {
          marketStake += b.amount;
          if (market.status === "RESOLVED" && b.outcome === market.resolvedOutcome) {
            marketCorrectBets++;
          }
        }

        const marketTxs = transactions.filter(t => t.userId === userId && t.marketId === market.id);
        let marketPayout = 0;
        let refunded = false;
        for (const t of marketTxs) {
          if (t.type === "PAYOUT") marketPayout += t.amount;
          if (t.type === "REFUND") refunded = true;
        }

        if (refunded) continue;

        stat.marketsParticipated += 1;
        totalStakes += marketStake;
        totalResolvedBets += userBets.length;
        correctBets += marketCorrectBets;

        // Gross calculations as preferred by user
        stat.totalWon += marketPayout;
        stat.totalLost += marketStake;

        // Streak is based on whether they correctly predicted the outcome
        streakData.push(marketCorrectBets > 0);
      }

      // Net profit
      stat.lifetimeEarnings = stat.totalWon - stat.totalLost;
      stat.roi = stat.totalLost > 0 ? Math.round((stat.totalWon / stat.totalLost) * 100) : 0;
      stat.accuracy = totalResolvedBets > 0 ? Math.round((correctBets / totalResolvedBets) * 100) : 0;

      let streak = 0;
      for (let i = streakData.length - 1; i >= 0; i--) {
        const won = streakData[i];
        if (streak === 0) {
          streak = won ? 1 : -1;
        } else if (streak > 0 && won) {
          streak++;
        } else if (streak < 0 && !won) {
          streak--;
        } else {
          break;
        }
      }
      stat.currentStreak = streak;
    }
  }

  const statsArray = Array.from(statsMap.values());
  statsArray.sort((a, b) => b.lifetimeEarnings - a.lifetimeEarnings);

  for (let i = 0; i < statsArray.length; i++) {
    const memberDoc = members.find(m => m.id === statsArray[i].userId);
    const weeklyRank = (memberDoc as { weekly_rank?: number } | undefined)?.weekly_rank;
    
    if (weeklyRank === undefined || weeklyRank === i) {
      statsArray[i].rankDelta = "SAME";
    } else if (weeklyRank > i) {
      statsArray[i].rankDelta = "UP"; 
    } else {
      statsArray[i].rankDelta = "DOWN";
    }
  }

  return NextResponse.json({ stats: statsArray });
}
