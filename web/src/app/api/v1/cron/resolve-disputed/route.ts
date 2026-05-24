import { NextResponse, type NextRequest } from "next/server";
import { FieldValue, Timestamp } from "firebase-admin/firestore";
import { getAdminDb } from "@/lib/firebase-admin";

// GET /api/v1/cron/resolve-disputed — called hourly by Vercel Cron.
// Finds markets stuck in VOTING for >48h and marks them DISPUTED, refunding bettors.
// Auth: Bearer ${CRON_SECRET}

export async function GET(req: NextRequest) {
  const authHeader = req.headers.get("authorization");
  const secret = process.env.CRON_SECRET;
  if (!secret || authHeader !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const db = getAdminDb();
  const cutoff = Timestamp.fromDate(new Date(Date.now() - 48 * 60 * 60 * 1000));

  const stuckSnap = await db
    .collection("markets")
    .where("status", "==", "VOTING")
    .where("votingStartedAt", "<=", cutoff)
    .get();

  let resolved = 0;

  for (const marketDoc of stuckSnap.docs) {
    const marketId = marketDoc.id;
    const market = marketDoc.data();

    const betsSnap = await db.collection("bets").where("marketId", "==", marketId).get();

    await db.runTransaction(async (tx) => {
      const marketRef = db.collection("markets").doc(marketId);
      const snap = await tx.get(marketRef);

      // skip if another process already handled it
      if (!snap.exists || snap.data()!.status !== "VOTING") return;

      const groupRef = db.collection("groups").doc(market.groupId as string);

      for (const betDoc of betsSnap.docs) {
        const bet = betDoc.data() as { userId: string; amount: number };
        const userRef = db.collection("users").doc(bet.userId);
        const userSnap = await tx.get(userRef);
        if (!userSnap.exists) continue;

        const currentBalance = (userSnap.data()?.balance as number) ?? 0;
        tx.update(userRef, { balance: currentBalance + bet.amount });

        const txRef = db.collection("transactions").doc();
        tx.set(txRef, {
          userId: bet.userId,
          marketId,
          type: "REFUND",
          amount: bet.amount,
          created_at: FieldValue.serverTimestamp(),
        });
      }

      tx.update(marketRef, { status: "DISPUTED" });
      tx.update(groupRef, { openMarketCount: FieldValue.increment(-1) });
    });

    resolved++;
  }

  return NextResponse.json({ resolved });
}
