// End-to-end integration test for POST /api/v1/markets against the Firestore + Auth emulators.
// Verifies: auth, validation, group membership check, atomic Firestore transaction, error paths.

import { initializeApp, deleteApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore, FieldValue } from "firebase-admin/firestore";

const API_URL = "http://localhost:3000/api/v1/markets";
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
    console.log(`  ✗ ${name}${detail ? "  → " + detail : ""}`);
  }
}

async function mintIdToken(uid) {
  // Admin SDK creates a custom token; exchange for an ID token via the Auth
  // emulator's REST endpoint.
  const customToken = await auth.createCustomToken(uid);
  const url = `http://${AUTH_HOST}/identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=fake-api-key`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token: customToken, returnSecureToken: true }),
  });
  if (!res.ok) {
    throw new Error(`Failed to exchange custom token: ${res.status} ${await res.text()}`);
  }
  const json = await res.json();
  return json.idToken;
}

async function seedUserAndGroup({ uid, balance, isMember, groupId = `group-${Date.now()}` }) {
  // Create the user record (matches the schema written by AuthContext on first sign-in).
  await db.collection("users").doc(uid).set({
    username: `Test ${uid.slice(0, 6)}`,
    avatarUrl: "",
    balance,
    groupIds: isMember ? [groupId] : [],
    created_at: FieldValue.serverTimestamp(),
  });
  await db.collection("groups").doc(groupId).set({
    name: "Test Group",
    inviteCode: "TESTABCD",
    memberCount: isMember ? 1 : 0,
    openMarketCount: 0,
    created_at: FieldValue.serverTimestamp(),
  });
  if (isMember) {
    await db.collection("groups").doc(groupId).collection("members").doc(uid).set({
      userId: uid,
      role: "owner",
      joined_at: FieldValue.serverTimestamp(),
    });
  }
  return groupId;
}

async function callApi(body, token) {
  const headers = { "Content-Type": "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(API_URL, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, body: json };
}

function validBody(groupId) {
  return {
    groupId,
    question: "Test question?",
    winCondition: "Yes outcome",
    loseCondition: "No outcome",
    deadline: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
    openingStake: 100,
    creatorOutcome: true,
  };
}

async function run() {
  console.log("\n=== POST /api/v1/markets — integration tests ===\n");

  // ------------------ 1. happy path ------------------
  console.log("1. Happy path");
  {
    const uid = `user-happy-${Date.now()}`;
    const groupId = await seedUserAndGroup({ uid, balance: 1000, isMember: true });
    const token = await mintIdToken(uid);
    const { status, body } = await callApi(validBody(groupId), token);

    ok("returns 201", status === 201, `got ${status} ${JSON.stringify(body)}`);
    ok("response has market id", typeof body.id === "string");

    if (body.id) {
      const marketSnap = await db.collection("markets").doc(body.id).get();
      const m = marketSnap.data();
      ok("market doc exists", marketSnap.exists);
      ok("market status === OPEN", m?.status === "OPEN");
      ok("yesPool + noPool === openingStake", m?.yesPool + m?.noPool === 100);
      ok("yesPool === 100 (interpretation B: full stake on YES)", m?.yesPool === 100);
      ok("noPool === 0 (interpretation B: nothing on NO)", m?.noPool === 0);
      ok("creatorId set", m?.creatorId === uid);
      ok("groupId set", m?.groupId === groupId);

      const userSnap = await db.collection("users").doc(uid).get();
      ok("balance debited 1000 → 900", userSnap.data()?.balance === 900);

      const txQuery = await db
        .collection("transactions")
        .where("userId", "==", uid)
        .where("marketId", "==", body.id)
        .get();
      ok("Transaction doc written", txQuery.size === 1);
      ok("Transaction type === BET", txQuery.docs[0]?.data().type === "BET");
      ok("Transaction amount === 100", txQuery.docs[0]?.data().amount === 100);

      // Interpretation B: creator's opening wager writes a real Bet doc.
      const betQuery = await db
        .collection("bets")
        .where("userId", "==", uid)
        .where("marketId", "==", body.id)
        .get();
      ok("Bet doc written for creator's opening wager", betQuery.size === 1);
      ok("Bet outcome === true (YES)", betQuery.docs[0]?.data().outcome === true);
      ok("Bet amount === 100", betQuery.docs[0]?.data().amount === 100);

      const groupSnap = await db.collection("groups").doc(groupId).get();
      ok("openMarketCount incremented to 1", groupSnap.data()?.openMarketCount === 1);
    }
  }

  // ------------------ 1b. happy path with NO outcome ------------------
  console.log("\n1b. Happy path — creator picks NO");
  {
    const uid = `user-no-${Date.now()}`;
    const groupId = await seedUserAndGroup({ uid, balance: 500, isMember: true });
    const token = await mintIdToken(uid);
    const { status, body } = await callApi(
      { ...validBody(groupId), openingStake: 75, creatorOutcome: false },
      token,
    );
    ok("returns 201", status === 201, `got ${status}`);
    if (body.id) {
      const m = (await db.collection("markets").doc(body.id).get()).data();
      ok("yesPool === 0 (full stake to NO)", m?.yesPool === 0);
      ok("noPool === 75 (full stake to NO)", m?.noPool === 75);
    }
  }

  // ------------------ 2. 401 no auth ------------------
  console.log("\n2. 401 — no Authorization header");
  {
    const { status } = await callApi(validBody("any-group"), null);
    ok("returns 401", status === 401, `got ${status}`);
  }

  // ------------------ 3. 401 bad token ------------------
  console.log("\n3. 401 — invalid token");
  {
    const { status } = await callApi(validBody("any-group"), "this-is-not-a-real-token");
    ok("returns 401", status === 401, `got ${status}`);
  }

  // ------------------ 4. 400 validation failure ------------------
  console.log("\n4. 400 — validation failures");
  {
    const uid = `user-validation-${Date.now()}`;
    const groupId = await seedUserAndGroup({ uid, balance: 1000, isMember: true });
    const token = await mintIdToken(uid);

    // Missing required field
    const r1 = await callApi({ ...validBody(groupId), question: "" }, token);
    ok("empty question → 400", r1.status === 400, `got ${r1.status}`);

    // Past deadline
    const r2 = await callApi(
      { ...validBody(groupId), deadline: new Date(Date.now() - 1000).toISOString() },
      token,
    );
    ok("past deadline → 400", r2.status === 400, `got ${r2.status}`);

    // Negative stake
    const r3 = await callApi({ ...validBody(groupId), openingStake: -5 }, token);
    ok("negative stake → 400", r3.status === 400, `got ${r3.status}`);
  }

  // ------------------ 5. 403 not a member ------------------
  console.log("\n5. 403 — user not a group member");
  {
    const uid = `user-nonmember-${Date.now()}`;
    const groupId = await seedUserAndGroup({ uid, balance: 1000, isMember: false });
    const token = await mintIdToken(uid);
    const { status, body } = await callApi(validBody(groupId), token);
    ok("returns 403", status === 403, `got ${status} ${JSON.stringify(body)}`);
  }

  // ------------------ 6. 400 insufficient balance ------------------
  console.log("\n6. 400 — insufficient balance");
  {
    const uid = `user-broke-${Date.now()}`;
    const groupId = await seedUserAndGroup({ uid, balance: 50, isMember: true });
    const token = await mintIdToken(uid);
    const { status } = await callApi({ ...validBody(groupId), openingStake: 100 }, token);
    ok("returns 400", status === 400, `got ${status}`);
  }

  // ------------------ summary ------------------
  console.log(`\n=== ${pass} passed, ${fail} failed ===\n`);
  await deleteApp(app);
  process.exit(fail > 0 ? 1 : 0);
}

run().catch((err) => {
  console.error("Test runner crashed:", err);
  process.exit(2);
});
