import { NextResponse, type NextRequest } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { getAdminDb } from "@/lib/firebase-admin";
import { AuthError, requireAuth } from "@/lib/auth";
import { HttpError } from "@/lib/errors";
import type { Market } from "@/lib/types";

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

  const marketId = (await params).id;
  const db = getAdminDb();

  try {
    // Count members outside the transaction — Admin SDK read, bypasses rules.
    // Stored as votingMemberCount so the threshold is frozen at trigger time
    // and can't shift if someone joins mid-vote.
    const membersSnap = await db
      .collection("groups")
      .doc((await db.collection("markets").doc(marketId).get()).data()?.groupId)
      .collection("members")
      .get();
    const votingMemberCount = membersSnap.size;

    await db.runTransaction(async (tx) => {
      const marketRef = db.collection("markets").doc(marketId);
      const marketSnap = await tx.get(marketRef);

      if (!marketSnap.exists) {
        throw new HttpError(404, "Market not found");
      }

      const market = marketSnap.data() as Market;

      if (market.status !== "OPEN") {
        throw new HttpError(400, "Market is not OPEN");
      }

      if (market.deadline.toMillis() > Date.now()) {
        throw new HttpError(400, "Market deadline has not passed yet");
      }

      const memberRef = db
        .collection("groups")
        .doc(market.groupId)
        .collection("members")
        .doc(uid);

      const memberSnap = await tx.get(memberRef);
      if (!memberSnap.exists) {
        throw new HttpError(403, "User is not a member of this group");
      }

      tx.update(marketRef, {
        status: "VOTING",
        votingStartedAt: FieldValue.serverTimestamp(),
        votingMemberCount,
        voteYesCount: 0,
        voteNoCount: 0,
      });
    });

    return NextResponse.json({ success: true });
  } catch (err) {
    if (err instanceof HttpError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("POST /api/v1/markets/[id]/vote/trigger failed:", err);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

