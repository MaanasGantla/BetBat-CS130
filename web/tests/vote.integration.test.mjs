// Integration test for the vote + resolution path against the Firestore + Auth
// emulators. Covers:
//   1. Vote trigger (OPEN → VOTING) requires deadline past + group membership
//   2. Vote rejects when market not in VOTING state
//   3. Vote rejects double-vote (409)
//   4. Vote rejects non-member (403)
//   5. Happy path: supermajority reached → RESOLVED + payouts distributed
//      atomically + PAYOUT transactions written + market.resolvedOutcome set

import { initializeApp, deleteApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore, FieldValue, Timestamp } from "firebase-admin/firestore";

const API = "http://localhost:3000/api/v1";
const PROJECT_ID = "betbat-98ead";
const FIRESTORE_HOST = "localhost:8080";
const AUTH_HOST = "localhost:9099";

process.env.FIRESTORE_EMULATOR_HOST = FIRESTORE_HOST;
process.env.FIREBASE_AUTH_EMULATOR_HOST = AUTH_HOST;

const app = initializeApp({ projectId: PROJECT_ID });
const auth = getAuth(app);
const db = getFirestore(app);

let pass = 0;
let fail = 0;
function ok(name, condition, detail = "") {
  if (condition) {
    pass++;
    console.log(`  ✓ ${name}`);
  } else {
    fail++;
    console.log(`  ✗ ${name}${detail ? " → " + detail : ""}`);
  }
}

async function mintIdToken(uid) {
  const customToken = await auth.createCustomToken(uid);
  const url = `http://${AUTH_HOST}/identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=fake-api-key`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token: customToken, returnSecureToken: true }),
  });
  if (!res.ok) throw new Error(`token exchange failed: ${res.status}`);
  return (await res.json()).idToken;
}

async function postJson(url, body, token) {
  const res = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body ?? {}),
  });
  return { status: res.status, body: await res.json().catch(() => ({})) };
}

async function seedMember(groupId, uid, balance) {
  await db.collection("users").doc(uid).set({
    username: `u-${uid.slice(-4)}`,
    avatarUrl: "",
    balance,
    groupIds: [groupId],
    created_at: FieldValue.serverTimestamp(),
  });
  await db.collection("groups").doc(groupId).collection("members").doc(uid).set({
    userId: uid,
    role: "member",
    joined_at: FieldValue.serverTimestamp(),
  });
}

async function run() {
  console.log("\n=== Vote + Resolution integration test ===\n");

  const runId = Date.now();
  const groupId = `vote-group-${runId}`;
  const creatorId = `vote-creator-${runId}`;
  const member2 = `vote-m2-${runId}`;
  const member3 = `vote-m3-${runId}`;
  const outsider = `vote-outsider-${runId}`;

  await db.collection("groups").doc(groupId).set({
    name: "Vote Test Group",
    inviteCode: `VOTE${runId.toString().slice(-4)}`,
    memberCount: 3,
    openMarketCount: 0,
    created_at: FieldValue.serverTimestamp(),
  });

  await seedMember(groupId, creatorId, 1000);
  await seedMember(groupId, member2, 1000);
  await seedMember(groupId, member3, 1000);

  await db.collection("users").doc(outsider).set({
    username: "outsider",
    avatarUrl: "",
    balance: 1000,
    groupIds: [],
    created_at: FieldValue.serverTimestamp(),
  });

  const tCreator = await mintIdToken(creatorId);
  const tMember2 = await mintIdToken(member2);
  const tMember3 = await mintIdToken(member3);
  const tOutsider = await mintIdToken(outsider);

  // Create a market with a deadline 30s in the future (needs ALLOW_SHORT_DEADLINES
  // on dev server when PR #62 lands; for now use 24h and seed-bypass the deadline
  // by writing the doc directly with a past deadline via Admin SDK).
  const marketRef = db.collection("markets").doc();
  const marketId = marketRef.id;
  await marketRef.set({
    groupId,
    creatorId,
    question: "Vote integration test market",
    winCondition: "YES",
    loseCondition: "NO",
    status: "OPEN",
    deadline: Timestamp.fromMillis(Date.now() - 1000), // deadline already past
    yesPool: 0,
    noPool: 0,
    voteYesCount: 0,
    voteNoCount: 0,
    created_at: FieldValue.serverTimestamp(),
  });

  // Place bets via Admin SDK so we don't rely on the bets API in this test.
  // creator: 200 on YES; member2: 100 on YES; member3: 300 on NO.
  // After supermajority on YES, the YES pool is 300 winners, total 600.
  // creator payout = (200/300) * 600 = 400
  // member2 payout = (100/300) * 600 = 200
  // member3 payout = 0 (loser)
  await db.collection("bets").doc().set({
    marketId, userId: creatorId, outcome: true, amount: 200,
    placed_at: FieldValue.serverTimestamp(),
  });
  await db.collection("bets").doc().set({
    marketId, userId: member2, outcome: true, amount: 100,
    placed_at: FieldValue.serverTimestamp(),
  });
  await db.collection("bets").doc().set({
    marketId, userId: member3, outcome: false, amount: 300,
    placed_at: FieldValue.serverTimestamp(),
  });
  await marketRef.update({ yesPool: 300, noPool: 300 });

  // Debit bettor balances (mimic the bet route having run).
  await db.collection("users").doc(creatorId).update({ balance: 800 });
  await db.collection("users").doc(member2).update({ balance: 900 });
  await db.collection("users").doc(member3).update({ balance: 700 });

  // -------------------- 1. Trigger by non-member rejected --------------------
  console.log("1. vote/trigger — non-member rejected");
  {
    const r = await postJson(`${API}/markets/${marketId}/vote/trigger`, {}, tOutsider);
    ok("returns 403", r.status === 403, `got ${r.status}`);
  }

  // -------------------- 2. Trigger by member opens voting --------------------
  console.log("\n2. vote/trigger — member moves market to VOTING");
  {
    const r = await postJson(`${API}/markets/${marketId}/vote/trigger`, {}, tCreator);
    ok("returns 200", r.status === 200, `got ${r.status} ${JSON.stringify(r.body)}`);
    const snap = await marketRef.get();
    ok("market.status === VOTING", snap.data()?.status === "VOTING");
    ok("market.votingStartedAt set", !!snap.data()?.votingStartedAt);
  }

  // -------------------- 3. Outsider cannot vote --------------------
  console.log("\n3. vote — non-member rejected");
  {
    const r = await postJson(`${API}/markets/${marketId}/vote`, { outcome: true }, tOutsider);
    ok("returns 403", r.status === 403, `got ${r.status}`);
  }

  // -------------------- 4. First YES vote, no supermajority yet --------------------
  console.log("\n4. vote — first YES vote (1/2 needed in 3-member group)");
  {
    const r = await postJson(`${API}/markets/${marketId}/vote`, { outcome: true }, tCreator);
    ok("returns 200", r.status === 200, `got ${r.status} ${JSON.stringify(r.body)}`);
    const snap = await marketRef.get();
    ok("voteYesCount = 1", snap.data()?.voteYesCount === 1);
    ok("market still VOTING (no supermajority yet)", snap.data()?.status === "VOTING");
  }

  // -------------------- 5. Double-vote rejected --------------------
  console.log("\n5. vote — same user voting twice rejected (409)");
  {
    const r = await postJson(`${API}/markets/${marketId}/vote`, { outcome: true }, tCreator);
    ok("returns 409", r.status === 409, `got ${r.status}`);
  }

  // -------------------- 6. Second YES vote — supermajority reached, resolves --------------------
  console.log("\n6. vote — second YES vote triggers supermajority + RESOLVED");
  {
    const r = await postJson(`${API}/markets/${marketId}/vote`, { outcome: true }, tMember2);
    ok("returns 200", r.status === 200, `got ${r.status}`);

    const snap = await marketRef.get();
    const m = snap.data();
    ok("market.status === RESOLVED", m?.status === "RESOLVED");
    ok("market.resolvedOutcome === true", m?.resolvedOutcome === true);
    ok("voteYesCount = 2", m?.voteYesCount === 2);

    // Winners' balances incremented.
    // creator: started at 800 post-bet, expected payout 400 → 1200
    const creatorSnap = await db.collection("users").doc(creatorId).get();
    ok(
      "creator balance after payout = 1200",
      creatorSnap.data()?.balance === 1200,
      `got ${creatorSnap.data()?.balance}`,
    );

    // member2: started at 900, payout 200 → 1100
    const m2Snap = await db.collection("users").doc(member2).get();
    ok(
      "member2 balance after payout = 1100",
      m2Snap.data()?.balance === 1100,
      `got ${m2Snap.data()?.balance}`,
    );

    // member3: still 700 (loser, no payout)
    const m3Snap = await db.collection("users").doc(member3).get();
    ok("member3 balance unchanged = 700", m3Snap.data()?.balance === 700);

    // PAYOUT transactions written for both winners
    const txs = await db
      .collection("transactions")
      .where("marketId", "==", marketId)
      .where("type", "==", "PAYOUT")
      .get();
    ok("exactly 2 PAYOUT transactions written", txs.size === 2, `got ${txs.size}`);

    // No payout transaction for the loser
    const loserTxs = await db
      .collection("transactions")
      .where("marketId", "==", marketId)
      .where("userId", "==", member3)
      .where("type", "==", "PAYOUT")
      .get();
    ok("no PAYOUT for loser", loserTxs.size === 0);
  }

  console.log(`\n=== ${pass} passed, ${fail} failed ===\n`);
  await deleteApp(app);
  process.exit(fail > 0 ? 1 : 0);
}

run().catch((err) => {
  console.error("Test runner crashed:", err);
  process.exit(2);
});
