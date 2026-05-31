import { NextResponse, type NextRequest } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { getAdminDb } from "@/lib/firebase-admin";
import { AuthError, requireAuth } from "@/lib/auth";
import { supermajorityReached, calculatePayout } from "@/lib/resolution";

// POST /api/v1/markets/:id/vote — cast a YES/NO vote on a VOTING market.
// Uses vote doc ID {marketId}_{uid} for idempotent duplicate detection.
// After the vote is recorded, checks for supermajority and resolves if reached.

type VoteTxResult = {
  groupId: string;
  voteYesCount: number;
  voteNoCount: number;
};

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id: marketId } = await params;

  let uid: string;
  try {
    ({ uid } = await requireAuth(req));
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Authentication failed" }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Body must be valid JSON" }, { status: 400 });
  }

  if (
    typeof body !== "object" ||
    body === null ||
    typeof (body as Record<string, unknown>).outcome !== "boolean"
  ) {
    return NextResponse.json(
      { error: "outcome is required and must be a boolean" },
      { status: 400 },
    );
  }

  const outcome = (body as { outcome: boolean }).outcome;
  const db = getAdminDb();

  try {
    const voteDocId = `${marketId}_${uid}`;

    const txResult = await db.runTransaction(async (tx): Promise<VoteTxResult> => {
      const marketRef = db.collection("markets").doc(marketId);
      const voteRef = db.collection("votes").doc(voteDocId);

      const [marketSnap, voteSnap] = await Promise.all([tx.get(marketRef), tx.get(voteRef)]);

      if (!marketSnap.exists) {
        throw new HttpError(404, "Market not found");
      }

      const market = marketSnap.data()!;

      if (market.status !== "VOTING") {
        throw new HttpError(400, "Market is not in voting phase");
      }

      const memberRef = db
        .collection("groups")
        .doc(market.groupId as string)
        .collection("members")
        .doc(uid);
      const memberSnap = await tx.get(memberRef);
      if (!memberSnap.exists) {
        throw new HttpError(403, "User is not a member of this group");
      }

      if (voteSnap.exists) {
        throw new HttpError(400, "Already voted on this market");
      }

      tx.set(voteRef, {
        marketId,
        userId: uid,
        outcome,
        created_at: FieldValue.serverTimestamp(),
      });

      tx.update(marketRef, {
        [outcome ? "voteYesCount" : "voteNoCount"]: FieldValue.increment(1),
      });

      const newYes = ((market.voteYesCount as number) ?? 0) + (outcome ? 1 : 0);
      const newNo = ((market.voteNoCount as number) ?? 0) + (outcome ? 0 : 1);

      return {
        groupId: market.groupId as string,
        voteYesCount: newYes,
        voteNoCount: newNo,
      };
    });

    const groupSnap = await db.collection("groups").doc(txResult.groupId).get();
    const memberCount = (groupSnap.data()?.memberCount as number) ?? 0;

    const yesVotes = txResult.voteYesCount;
    const noVotes = txResult.voteNoCount;
    const winningOutcome = yesVotes >= noVotes;
    const winningVotes = winningOutcome ? yesVotes : noVotes;

    if (supermajorityReached(winningVotes, memberCount)) {
      await checkAndResolve(marketId, txResult.groupId, winningOutcome);
    }

    return NextResponse.json({ ok: true }, { status: 200 });
  } catch (err) {
    if (err instanceof HttpError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("POST /api/v1/markets/:id/vote failed:", err);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

async function checkAndResolve(marketId: string, groupId: string, winningOutcome: boolean) {
  const db = getAdminDb();

  const betsSnap = await db.collection("bets").where("marketId", "==", marketId).get();
  const bets = betsSnap.docs.map((d) => ({ id: d.id, ...d.data() })) as Array<{
    id: string;
    userId: string;
    outcome: boolean;
    amount: number;
  }>;

  const winningBets = bets.filter((b) => b.outcome === winningOutcome);
  const winningPool = winningBets.reduce((s, b) => s + b.amount, 0);
  const totalPool = bets.reduce((s, b) => s + b.amount, 0);

  await db.runTransaction(async (tx) => {
    const marketRef = db.collection("markets").doc(marketId);
    const marketSnap = await tx.get(marketRef);

    // abort if another concurrent vote already resolved this
    if (!marketSnap.exists || marketSnap.data()!.status !== "VOTING") return;

    const groupRef = db.collection("groups").doc(groupId);

    for (const bet of winningBets) {
      const payout = calculatePayout(bet.amount, winningPool, totalPool);
      if (payout <= 0) continue;

      const userRef = db.collection("users").doc(bet.userId);
      const userSnap = await tx.get(userRef);
      if (!userSnap.exists) continue;

      const currentBalance = (userSnap.data()?.balance as number) ?? 0;
      tx.update(userRef, { balance: currentBalance + payout });

      const txRef = db.collection("transactions").doc();
      tx.set(txRef, {
        userId: bet.userId,
        marketId,
        type: "PAYOUT",
        amount: payout,
        created_at: FieldValue.serverTimestamp(),
      });
    }

    tx.update(marketRef, {
      status: "RESOLVED",
      resolvedOutcome: winningOutcome,
    });

    tx.update(groupRef, { openMarketCount: FieldValue.increment(-1) });
  });
}

class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
