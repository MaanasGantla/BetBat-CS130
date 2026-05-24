import { NextResponse, type NextRequest } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { getAdminDb } from "@/lib/firebase-admin";
import { AuthError, requireAuth } from "@/lib/auth";

// POST /api/v1/markets/:id/vote/trigger — transition an OPEN market to VOTING.
// Only callable after the deadline has passed; caller must be a group member.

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

  const db = getAdminDb();

  try {
    const marketRef = db.collection("markets").doc(marketId);
    const marketSnap = await marketRef.get();

    if (!marketSnap.exists) {
      return NextResponse.json({ error: "Market not found" }, { status: 404 });
    }

    const market = marketSnap.data()!;

    if (market.status !== "OPEN") {
      return NextResponse.json({ error: "Market is not open" }, { status: 400 });
    }

    const deadlineMs = market.deadline.toMillis ? market.deadline.toMillis() : market.deadline.seconds * 1000;
    if (deadlineMs >= Date.now()) {
      return NextResponse.json({ error: "Deadline has not passed yet" }, { status: 400 });
    }

    const memberRef = db.collection("groups").doc(market.groupId).collection("members").doc(uid);
    const memberSnap = await memberRef.get();
    if (!memberSnap.exists) {
      return NextResponse.json({ error: "User is not a member of this group" }, { status: 403 });
    }

    await marketRef.update({
      status: "VOTING",
      votingStartedAt: FieldValue.serverTimestamp(),
      voteYesCount: 0,
      voteNoCount: 0,
    });

    return NextResponse.json({ ok: true }, { status: 200 });
  } catch (err) {
    console.error("POST /api/v1/markets/:id/vote/trigger failed:", err);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
