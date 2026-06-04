import { NextResponse, type NextRequest } from "next/server";
import { FieldValue, Timestamp } from "firebase-admin/firestore";
import { getAdminDb } from "@/lib/firebase-admin";
import { AuthError, requireAuth } from "@/lib/auth";
import { HttpError } from "@/lib/errors";
import {
  splitOpeningStake,
  validateMarketCreate,
} from "@/lib/market-validation";
import { checkAndIncrementRateLimit } from "@/lib/rate-limit";

// Per-user daily cap on market creations. Mitigates spam without
// constraining realistic friend-group usage.
const MARKET_CREATE_DAILY_LIMIT = 20;

// POST /api/v1/markets — create a market in a group.
//
// Implements design doc §3 API Descriptions:
//   "Pre: user is group member, body has valid structure.
//    Post: Firestore doc created with status=OPEN.
//    Error: 403 if not member"
//
// Implements design doc §3 Data Model atomicity guarantee:
//   "All coin operations (bet placement, payout) run inside Firestore
//    transactions to ensure atomicity and prevent double-spend."
//
// SPEC INTERPRETATION (see lib/market-validation.ts header for full context):
//
// • Interpretation B (current): creator picks a side, full stake goes into
//   that pool, AND we write a Bet doc to record the wager.
// • Interpretation A: creator stake is a 50/50 seed, no Bet doc, no side.
//
// To revert to A:
//   1) Don't destructure `creatorOutcome` from validation.value
//   2) Call `splitOpeningStake(openingStake)` without the second arg
//   3) Delete the `tx.set(betRef, ...)` block below
//   4) Make `creatorOutcome` optional in market-validation.ts

export async function POST(req: NextRequest) {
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

  // 2) Parse + validate body shape (pure function, fully unit-tested).
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Body must be valid JSON" }, { status: 400 });
  }

  // Demo/dev environments may set ALLOW_SHORT_DEADLINES=true to permit
  // sub-1-hour deadlines for live demos and seed scripts. Off by default.
  const allowShortDeadlines = process.env.ALLOW_SHORT_DEADLINES === "true";
  const validation = validateMarketCreate(body, { allowShortDeadlines });
  if (!validation.ok) {
    return NextResponse.json(
      { error: "Validation failed", details: validation.errors },
      { status: 400 },
    );
  }

  const {
    groupId,
    question,
    winCondition,
    loseCondition,
    openingStake,
    creatorOutcome,
    deadlineDate,
  } = validation.value;

  // 3) Atomic transaction — all reads first, then all writes.
  // Throws on any precondition failure; we map to HTTP status below.
  const db = getAdminDb();
  try {
    const marketId = await db.runTransaction(async (tx) => {
      const userRef = db.collection("users").doc(uid);
      const memberRef = db
        .collection("groups")
        .doc(groupId)
        .collection("members")
        .doc(uid);
      const groupRef = db.collection("groups").doc(groupId);

      const [userSnap, memberSnap, groupSnap] = await Promise.all([
        tx.get(userRef),
        tx.get(memberRef),
        tx.get(groupRef),
      ]);

      if (!groupSnap.exists) {
        throw new HttpError(404, "Group not found");
      }
      if (!memberSnap.exists) {
        throw new HttpError(403, "User is not a member of this group");
      }
      if (!userSnap.exists) {
        throw new HttpError(404, "User profile not found");
      }

      // Daily rate limit. Reads + increments the per-action counter on the
      // user doc inside this same transaction so the limit is atomic with
      // the market creation itself.
      const decision = await checkAndIncrementRateLimit({
        tx,
        userRef,
        action: "marketCreate",
        limit: MARKET_CREATE_DAILY_LIMIT,
      });
      if (!decision.allowed) {
        throw new HttpError(
          429,
          `Daily market creation limit reached (${decision.limit}/day)`,
        );
      }

      const balance = (userSnap.data()?.balance as number) ?? 0;
      if (balance < openingStake) {
        throw new HttpError(400, "Insufficient balance for opening stake");
      }

      // All reads done — now writes.
      // Interpretation B: creator's full opening stake goes into the chosen pool.
      const { yesPool, noPool } = splitOpeningStake(openingStake, creatorOutcome);
      const marketRef = db.collection("markets").doc();
      const betRef = db.collection("bets").doc();
      const txRef = db.collection("transactions").doc();

      tx.set(marketRef, {
        groupId,
        creatorId: uid,
        question,
        winCondition,
        loseCondition,
        status: "OPEN",
        deadline: Timestamp.fromDate(deadlineDate),
        yesPool,
        noPool,
        created_at: FieldValue.serverTimestamp(),
      });

      tx.update(userRef, { balance: balance - openingStake });

      // Creator's opening wager is a real bet on a chosen side.
      tx.set(betRef, {
        marketId: marketRef.id,
        groupId,
        userId: uid,
        outcome: creatorOutcome,
        amount: openingStake,
        placed_at: FieldValue.serverTimestamp(),
      });

      tx.set(txRef, {
        userId: uid,
        marketId: marketRef.id,
        type: "BET",
        amount: openingStake,
        created_at: FieldValue.serverTimestamp(),
      });

      // Maintain denormalized counter on the group (set up in #4).
      tx.update(groupRef, { openMarketCount: FieldValue.increment(1) });

      return marketRef.id;
    });

    return NextResponse.json({ id: marketId }, { status: 201 });
  } catch (err) {
    if (err instanceof HttpError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    // Surface unexpected errors with a server log; never leak internals to client.
    console.error("POST /api/v1/markets failed:", err);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
