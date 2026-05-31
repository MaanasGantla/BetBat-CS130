import { NextResponse, type NextRequest } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { getAdminDb } from "@/lib/firebase-admin";
import { AuthError, requireAuth } from "@/lib/auth";
import { validateBet } from "@/lib/bet-validation";

// POST /api/v1/markets/:id/bets — place a bet on an OPEN market.
//
// Implements design doc §3 API Descriptions:
//   "Pre: market is OPEN, user is group member, balance >= amount.
//    Post: atomic deduction + pool increment.
//    Error: 400 if insufficient balance"
//
// All four writes (bets doc, transactions doc, users.balance debit, and the
// market pool increment) happen inside one Firestore transaction so the
// coin-conservation invariant from the design doc Data Model section is
// preserved under concurrent writes.

export async function POST(
  req: NextRequest,
  ctx: { params: Promise<{ id: string }> },
) {
  // 1) Authn — reject unauthenticated requests with 401 (Security QAS).
  let uid: string;
  try {
    ({ uid } = await requireAuth(req));
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Authentication failed" }, { status: 401 });
  }

  // 2) Extract market ID from the route params (App Router async params).
  const { id: marketId } = await ctx.params;
  if (!marketId) {
    return NextResponse.json({ error: "Market ID is required" }, { status: 400 });
  }

  // 3) Parse + validate body shape (pure function, fully unit-tested).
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

  // 4) Atomic transaction — all reads first, then all writes.
  // Throws on any precondition failure; we map to HTTP status below.
  const db = getAdminDb();
  try {
    const betId = await db.runTransaction(async (tx) => {
      const marketRef = db.collection("markets").doc(marketId);
      const userRef = db.collection("users").doc(uid);

      // Read the market first to discover its groupId; membership ref depends
      // on it. All reads must precede any writes inside a Firestore transaction.
      const marketSnap = await tx.get(marketRef);
      if (!marketSnap.exists) {
        throw new HttpError(404, "Market not found");
      }

      const market = marketSnap.data()!;
      const groupId = market.groupId as string;

      const memberRef = db
        .collection("groups")
        .doc(groupId)
        .collection("members")
        .doc(uid);

      const [memberSnap, userSnap] = await Promise.all([
        tx.get(memberRef),
        tx.get(userRef),
      ]);

      // Group membership gate per design doc Data Model: coin operations require
      // the user be a member of the market's group. Mirrors POST /api/v1/markets.
      if (!memberSnap.exists) {
        throw new HttpError(403, "User is not a member of this market's group");
      }

      // Market state gate: only OPEN markets accept bets. 409 because the
      // resource's current state prevents the operation.
      if (market.status !== "OPEN") {
        throw new HttpError(409, "Market is not open for bets");
      }

      // Balance precondition.
      const balance = (userSnap.data()?.balance as number) ?? 0;
      if (balance < amount) {
        throw new HttpError(400, "Insufficient balance");
      }

      // All reads done — now writes.
      const betRef = db.collection("bets").doc();
      const txRef = db.collection("transactions").doc();

      tx.update(userRef, { balance: FieldValue.increment(-amount) });
      tx.update(marketRef, {
        [outcome ? "yesPool" : "noPool"]: FieldValue.increment(amount),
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

      return betRef.id;
    });

    return NextResponse.json({ id: betId }, { status: 201 });
  } catch (err) {
    if (err instanceof HttpError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    // Surface unexpected errors with a server log; never leak internals to client.
    console.error("POST /api/v1/markets/[id]/bets failed:", err);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

// Local error class so transaction logic can short-circuit with a status code
// rather than wrapping every check in a separate Promise rejection.
class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
