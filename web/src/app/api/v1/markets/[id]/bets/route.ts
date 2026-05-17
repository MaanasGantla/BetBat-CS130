import { NextResponse, type NextRequest } from "next/server";
import { FieldValue, Timestamp } from "firebase-admin/firestore";
import { getAdminDb } from "@/lib/firebase-admin";
import { AuthError, requireAuth } from "@/lib/auth";
import { validateBet } from "@/lib/bet-validation";

class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export async function POST(req: NextRequest) {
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

  const validation = validateBet(body);
  if (!validation.ok) {
    return NextResponse.json(
      { error: "Validation failed", details: validation.errors },
      { status: 400 },
    );
  }
  const { amount, outcome } = validation.value;

  const db = getAdminDb();
  try {
    const marketId = await db.runTransaction(async (tx) => {
      const url = new URL(req.url);
      const marketId = url.pathname.split("/").filter(Boolean)[3];

      if (!marketId) {
        throw new HttpError(400, "Market ID is required");
      }

      const marketRef = db.collection("markets").doc(marketId);
      const marketSnap = await tx.get(marketRef);

      if (!marketSnap.exists) {
        throw new HttpError(404, "Market not found");
      }

      const market = marketSnap.data()!;
      if (market.status !== "OPEN") {
        throw new HttpError(400, "Market is not open for bets");
      }

      const userRef = db.collection("users").doc(uid);
      const userSnap = await tx.get(userRef);
      const balance = (userSnap.data()?.balance as number) ?? 0;

      if (balance < amount) {
        throw new HttpError(400, "Insufficient balance");
      }

      const betRef = db.collection("bets").doc();
      const txRef = db.collection("transactions").doc();

      tx.update(userRef, { balance: FieldValue.increment(-amount) });

      tx.update(marketRef, {
        [`${outcome ? "yesPool" : "noPool"}`]: FieldValue.increment(amount),
      });

      tx.set(betRef, {
        marketId,
        userId: uid,
        outcome,
        amount,
        placed_at: FieldValue.serverTimestamp(),
      });

      tx.set(txRef, {
        userId: uid,
        marketId,
        type: "BET",
        amount,
        created_at: FieldValue.serverTimestamp(),
      });

      return marketId;
    });

    return NextResponse.json({ marketId }, { status: 200 });
  } catch (err) {
    if (err instanceof HttpError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("POST /api/v1/markets/[id]/bets failed:", err);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}