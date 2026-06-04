import { NextResponse, type NextRequest } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { getAdminDb } from "@/lib/firebase-admin";
import { AuthError, requireAuth } from "@/lib/auth";
import { HttpError } from "@/lib/errors";
import type { Market, Group, Bet } from "@/lib/types";
import { calculatePayout, supermajorityThreshold } from "@/lib/resolution";
import { validateVote } from "@/lib/vote-validation";

export async function POST(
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

  let parsed: unknown;
  try {
    parsed = await req.json();
  } catch {
    return NextResponse.json({ error: "Body must be valid JSON" }, { status: 400 });
  }

  const validation = validateVote(parsed);
  if (!validation.ok) {
    return NextResponse.json(
      { error: "Validation failed", details: validation.errors },
      { status: 400 },
    );
  }
  const { outcome } = validation.value;

  const marketId = (await params).id;
  const db = getAdminDb();

  try {
    await db.runTransaction(async (tx) => {
      const marketRef = db.collection("markets").doc(marketId);
      const voteRef = db.collection("votes").doc(`${marketId}_${uid}`);

      const [marketSnap, voteSnap] = await Promise.all([
        tx.get(marketRef),
        tx.get(voteRef),
      ]);

      if (!marketSnap.exists) throw new HttpError(404, "Market not found");
      const market = marketSnap.data() as Market;

      if (market.status !== "VOTING") {
        throw new HttpError(400, "Market is not in VOTING state");
      }
      if (voteSnap.exists) {
        throw new HttpError(409, "User has already voted on this market");
      }

      const specificGroupRef = db.collection("groups").doc(market.groupId);
      const specificMemberRef = specificGroupRef.collection("members").doc(uid);

      const [groupSnap, memberSnap] = await Promise.all([
        tx.get(specificGroupRef),
        tx.get(specificMemberRef),
      ]);

      if (!groupSnap.exists) throw new HttpError(404, "Group not found");
      if (!memberSnap.exists) throw new HttpError(403, "User is not a member of this group");

      const group = groupSnap.data() as Group;

      const newYesCount = (market.voteYesCount || 0) + (outcome ? 1 : 0);
      const newNoCount = (market.voteNoCount || 0) + (!outcome ? 1 : 0);

      // Supermajority threshold = ceil((2/3) * memberCount). The helper in
      // resolution.ts is the tested source of truth — don't reinline.
      const membersSnap = await db.collection("groups").doc(market.groupId).collection("members").get();
      const memberCount = membersSnap.size || group.memberCount || 1;
      const threshold = supermajorityThreshold(memberCount);
      let resolvedOutcome: boolean | null = null;

      if (newYesCount >= threshold) resolvedOutcome = true;
      else if (newNoCount >= threshold) resolvedOutcome = false;

      let bets: Bet[] = [];
      if (resolvedOutcome !== null) {
        const betsSnap = await tx.get(db.collection("bets").where("marketId", "==", marketId));
        bets = betsSnap.docs.map(d => d.data() as Bet);
      }

      tx.set(voteRef, {
        marketId,
        groupId: market.groupId,
        userId: uid,
        outcome: outcome,
        created_at: FieldValue.serverTimestamp(),
      });

      if (resolvedOutcome !== null) {
        // RESOLUTION LOGIC

        const totalPool = market.yesPool + market.noPool;
        const winningPool = resolvedOutcome ? market.yesPool : market.noPool;

        if (winningPool === 0) {
          // Edge Case: Supermajority reached but nobody bet on the winning side. Refund everyone.
          for (const bet of bets) {
            const userRef = db.collection("users").doc(bet.userId);
            tx.update(userRef, { balance: FieldValue.increment(bet.amount) });
            const txRef = db.collection("transactions").doc();
            tx.set(txRef, {
              userId: bet.userId,
              marketId,
              type: "REFUND",
              amount: bet.amount,
              created_at: FieldValue.serverTimestamp(),
            });
          }
          tx.update(marketRef, {
            status: "DISPUTED",
            voteYesCount: newYesCount,
            voteNoCount: newNoCount,
          });
        } else {
          // Normal Parimutuel Payout
          for (const bet of bets) {
            if (bet.outcome === resolvedOutcome) {
              const winnings = calculatePayout(bet.amount, winningPool, totalPool);
              const userRef = db.collection("users").doc(bet.userId);
              tx.update(userRef, { balance: FieldValue.increment(winnings) });
              const txRef = db.collection("transactions").doc();
              tx.set(txRef, {
                userId: bet.userId,
                marketId,
                type: "PAYOUT",
                amount: winnings,
                created_at: FieldValue.serverTimestamp(),
              });
            }
          }
          tx.update(marketRef, {
            status: "RESOLVED",
            resolvedOutcome,
            voteYesCount: newYesCount,
            voteNoCount: newNoCount,
          });
        }
      } else {
        tx.update(marketRef, {
          voteYesCount: newYesCount,
          voteNoCount: newNoCount,
        });
      }
    });

    return NextResponse.json({ success: true });
  } catch (err) {
    if (err instanceof HttpError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("POST /api/v1/markets/[id]/vote failed:", err);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

