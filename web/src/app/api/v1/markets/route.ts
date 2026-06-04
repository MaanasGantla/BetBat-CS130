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

const MARKET_CREATE_DAILY_LIMIT = 20;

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

      if (!groupSnap.exists) throw new HttpError(404, "Group not found");
      if (!memberSnap.exists) throw new HttpError(403, "User is not a member of this group");
      if (!userSnap.exists) throw new HttpError(404, "User profile not found");

      const decision = await checkAndIncrementRateLimit({
        tx,
        userRef,
        action: "marketCreate",
        limit: MARKET_CREATE_DAILY_LIMIT,
      });
      if (!decision.allowed) {
        throw new HttpError(429, `Daily market creation limit reached (${decision.limit}/day)`);
      }

      const balance = (userSnap.data()?.balance as number) ?? 0;
      if (balance < openingStake) {
        throw new HttpError(400, "Insufficient balance for opening stake");
      }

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

      tx.update(groupRef, { openMarketCount: FieldValue.increment(1) });

      return marketRef.id;
    });

    return NextResponse.json({ id: marketId }, { status: 201 });
  } catch (err) {
    if (err instanceof HttpError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("POST /api/v1/markets failed:", err);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
