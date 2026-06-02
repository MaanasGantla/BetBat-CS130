import { NextResponse, type NextRequest } from "next/server";
import { Timestamp, FieldValue } from "firebase-admin/firestore";
import { getAdminDb } from "@/lib/firebase-admin";
import type { Market, Bet } from "@/lib/types";

export async function GET(req: NextRequest) {
  // Fail closed in non-emulator environments. If CRON_SECRET is unset on a
  // live deployment, the endpoint refuses all requests — without this guard
  // a missing env var silently exposes a destructive endpoint that refunds
  // every VOTING-past-48h market.
  const isEmulator = !!process.env.FIRESTORE_EMULATOR_HOST;
  if (!isEmulator) {
    const secret = process.env.CRON_SECRET;
    const authHeader = req.headers.get("authorization");
    if (!secret || authHeader !== `Bearer ${secret}`) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
  }

  const db = getAdminDb();
  const FORTY_EIGHT_HOURS_MS = 48 * 60 * 60 * 1000;
  const cutoff = Timestamp.fromMillis(Date.now() - FORTY_EIGHT_HOURS_MS);

  try {
    const expiredSnapshot = await db
      .collection("markets")
      .where("status", "==", "VOTING")
      .where("votingStartedAt", "<=", cutoff)
      .get();

    let processedCount = 0;

    for (const doc of expiredSnapshot.docs) {
      const marketId = doc.id;

      try {
        await db.runTransaction(async (tx) => {
          const marketRef = db.collection("markets").doc(marketId);
          const marketSnap = await tx.get(marketRef);
          
          if (!marketSnap.exists) return;
          const market = marketSnap.data() as Market;

          // Double check inside transaction to prevent race conditions
          // with a vote that resolves it precisely as the cron runs.
          if (market.status !== "VOTING") return;

          const betsSnap = await tx.get(
            db.collection("bets").where("marketId", "==", marketId)
          );
          const bets = betsSnap.docs.map((d) => d.data() as Bet);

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

          tx.update(marketRef, { status: "DISPUTED" });
        });
        processedCount++;
      } catch (err) {
        console.error(`Failed to dispute and refund market ${marketId}:`, err);
      }
    }

    return NextResponse.json({
      success: true,
      processedCount,
    });
  } catch (err) {
    console.error("GET /api/v1/cron/resolve-disputed failed:", err);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
