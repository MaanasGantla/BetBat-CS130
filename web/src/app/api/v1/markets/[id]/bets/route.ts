import { NextResponse, type NextRequest } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { getAdminDb } from "@/lib/firebase-admin";
import { AuthError, requireAuth } from "@/lib/auth";
import { HttpError } from "@/lib/errors";
import { validateBetCreate } from "@/lib/bet-validation";
import { checkAndIncrementRateLimit } from "@/lib/rate-limit";

const BET_DAILY_LIMIT = 50;

// POST /api/v1/markets/:id/bets — place a bet on an open market.
// Atomically deducts from user balance, increments the chosen pool, and
// writes Bet + Transaction docs.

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

  const validation = validateBetCreate(body);
  if (!validation.ok) {
    return NextResponse.json(
      { error: "Validation failed", details: validation.errors },
      { status: 400 },
    );
  }

  const { outcome, amount } = validation.value;
  const db = getAdminDb();

  try {
    const betId = await db.runTransaction(async (tx) => {
      const marketRef = db.collection("markets").doc(marketId);
      const userRef = db.collection("users").doc(uid);

      const [marketSnap, userSnap] = await Promise.all([tx.get(marketRef), tx.get(userRef)]);

      if (!marketSnap.exists) {
        throw new HttpError(404, "Market not found");
      }
      if (!userSnap.exists) {
        throw new HttpError(404, "User profile not found");
      }

      const market = marketSnap.data()!;
      const balanceField = userSnap.data()?.balance;
      // Defense-in-depth: a missing balance field would otherwise default to 0,
      // letting any bet < 0 silently succeed against a corrupt user doc.
      // Firestore rules prevent client writes to users.balance — this guard
      // catches the case where the doc was created without the field.
      if (typeof balanceField !== "number") {
        throw new HttpError(500, "User profile is missing balance field");
      }
      const balance = balanceField;

      // Group-membership check. Same pattern as the vote route — any bet on a
      // market in a group the user is not in returns 403.
      const memberRef = db
        .collection("groups")
        .doc(market.groupId)
        .collection("members")
        .doc(uid);
      const memberSnap = await tx.get(memberRef);
      if (!memberSnap.exists) {
        throw new HttpError(403, "User is not a member of this group");
      }

      // Per-user daily bet rate limit — Arnav's 50/day cap from PR #54,
      // ported to the transactional helper for atomicity.
      const decision = await checkAndIncrementRateLimit({
        tx,
        userRef,
        action: "bets",
        limit: BET_DAILY_LIMIT,
      });
      if (!decision.allowed) {
        throw new HttpError(
          429,
          `Daily bet limit reached (${decision.limit}/day)`,
        );
      }

      if (market.status !== "OPEN") {
        throw new HttpError(400, "Market is not open for betting");
      }

      const deadlineMs = market.deadline.toMillis ? market.deadline.toMillis() : market.deadline.seconds * 1000;
      if (deadlineMs < Date.now()) {
        throw new HttpError(400, "Market deadline has passed");
      }

      if (balance < amount) {
        throw new HttpError(400, "Insufficient balance");
      }

      const betRef = db.collection("bets").doc();
      const txRef = db.collection("transactions").doc();

      tx.update(userRef, { balance: FieldValue.increment(-amount) });
      tx.update(marketRef, {
        [outcome ? "yesPool" : "noPool"]: FieldValue.increment(amount),
      });
      tx.set(betRef, {
        marketId,
        groupId: market.groupId,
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
    console.error("POST /api/v1/markets/:id/bets failed:", err);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

