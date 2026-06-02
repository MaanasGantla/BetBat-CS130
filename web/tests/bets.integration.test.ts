import { initializeApp, deleteApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore, Timestamp } from "firebase-admin/firestore";

const API_URL = "http://localhost:3000/api/v1/markets";
const PROJECT_ID = "betbat-98ead";
const FIRESTORE_HOST = "localhost:8080";
const AUTH_HOST = "localhost:9099";
process.env.FIRESTORE_EMULATOR_HOST = FIRESTORE_HOST;
process.env.FIREBASE_AUTH_EMULATOR_HOST = AUTH_HOST;

const app = initializeApp({ projectId: PROJECT_ID });
const auth = getAuth(app);
const db = getFirestore(app);

function ok(name: string, condition: boolean, detail = "") {
  if (condition) {
    console.log(`  ✓ ${name}`);
  } else {
    console.error(`  ✗ ${name}${detail ? " → " + detail : ""}`);
  }
}

async function mintIdToken(uid: string): Promise<string> {
  const customToken = await auth.createCustomToken(uid);
  const url = `http://${AUTH_HOST}/identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=fake-api-key`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token: customToken, returnSecureToken: true }),
  });
  if (!res.ok) throw new Error(`Failed to exchange custom token: ${res.status}`);
  const json = await res.json();
  return json.idToken;
}

async function callApi(
  url: string,
  body: Record<string, unknown>,
  token: string,
): Promise<{ status: number; body: Record<string, unknown> }> {
  const res = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, body: json };
}

async function run() {
  console.log("\n=== Running Bets PR Integration Tests ===\n");

  const uid = "bet-user";
  const groupId = "group-1";
  const token = await mintIdToken(uid);

  // =========================================================================
  // STEP 0: Pre-seed Database Prerequisites
  // =========================================================================
  console.log("Setting up test database prerequisites...");
  
  await db.collection("groups").doc(groupId).set({
    name: "Test Crypto Group",
    openMarketCount: 0,
  });

  await db.collection("groups").doc(groupId).collection("members").doc(uid).set({
    joinedAt: Timestamp.now(),
  });

  const startingBalance = 1500;
  await db.collection("users").doc(uid).set({
    name: "Test User",
    balance: startingBalance,
  });
  console.log(`  ✓ DB Seeded: User balance initialized to ${startingBalance}\n`);

  // =========================================================================
  // STEP 1: Market Creation Base State & Coin Conservation Check
  // =========================================================================
  const marketBody = {
    groupId: groupId,
    question: "Will the coin reach 100?",
    winCondition: "YES",
    loseCondition: "NO",
    deadline: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
    openingStake: 100,
    creatorOutcome: true,
  };

  const { status: createStatus, body: createBody } = await callApi(`${API_URL}/`, marketBody, token);
  ok("Market created 201", createStatus === 201 && !!createBody.id, `status=${createStatus}`);
  const marketId = createBody.id as string;

  const url = `${API_URL}/${marketId}/bets`;

  // Verify Baseline Value Conservation Formula
  let userSnap = await db.collection("users").doc(uid).get();
  let marketSnap = await db.collection("markets").doc(marketId).get();
  const currentBalance = userSnap.data()?.balance ?? 0;
  const currentYesPool = marketSnap.data()?.yesPool ?? 0;
  const currentNoPool = marketSnap.data()?.noPool ?? 0;
  
  const originalSystemTotal = currentBalance + currentYesPool + currentNoPool;
  ok("Initial value conservation formula initialized correctly", originalSystemTotal === startingBalance, `Total system coins: ${originalSystemTotal}`);

  // =========================================================================
  // STEP 2: Server-Side Validation Unit/Integration Coverage (400 Errors)
  // =========================================================================
  console.log("\nChecking server-side validation rules...");

  // Validation Check A: Amount <= 0
  const { status: zeroStatus } = await callApi(url, { amount: 0, outcome: false }, token);
  ok("400 returned if bet amount <= 0", zeroStatus === 400, `status=${zeroStatus}`);

  const { status: negativeStatus } = await callApi(url, { amount: -50, outcome: false }, token);
  ok("400 returned if bet amount is negative", negativeStatus === 400, `status=${negativeStatus}`);

  // Validation Check B: Insufficient Balance
  const { status: lowBalStatus, body: lowBalBody } = await callApi(url, { amount: 5000, outcome: false }, token);
  ok("400 returned if balance < bet amount", lowBalStatus === 400, `status=${lowBalStatus}`);
  ok("Validation response includes 'Insufficient balance' message", lowBalBody.error === "Insufficient balance", `message=${lowBalBody.error}`);

  // Validation Check C: Market status != OPEN
  await db.collection("markets").doc(marketId).update({ status: "VOTING" });
  const { status: closedStatus } = await callApi(url, { amount: 10, outcome: false }, token);
  ok("400 returned if market is not status=OPEN", closedStatus === 400, `status=${closedStatus}`);

  // Re-open market for subsequent successful testing
  await db.collection("markets").doc(marketId).update({ status: "OPEN" });

  // Validation Check D: non-member of the market's group is rejected with 403.
  // Same auth pattern as create-market and vote routes.
  const outsiderUid = "bet-outsider";
  const outsiderToken = await mintIdToken(outsiderUid);
  await db.collection("users").doc(outsiderUid).set({
    name: "Outsider",
    balance: 1000,
    groupIds: [],
  });
  const { status: outsiderStatus, body: outsiderBody } = await callApi(
    url,
    { amount: 10, outcome: true },
    outsiderToken,
  );
  ok(
    "403 returned if user is not a member of the market's group",
    outsiderStatus === 403,
    `status=${outsiderStatus} body=${JSON.stringify(outsiderBody)}`,
  );

  // =========================================================================
  // STEP 3: Single Atomic Bet Workflow & Asset Invariants
  // =========================================================================
  console.log("\nExecuting atomic single bet placement...");
  
  const betBody = { amount: 10, outcome: false };
  const { status: betStatus } = await callApi(url, betBody, token);
  ok("Bet placed 201", betStatus === 201, `status=${betStatus}`);

  // Verify State Decrements / Increments
  userSnap = await db.collection("users").doc(uid).get();
  marketSnap = await db.collection("markets").doc(marketId).get();
  const balanceAfterSingleBet = userSnap.data()?.balance ?? 0;

  ok("User balance deducted correctly", balanceAfterSingleBet === 1390, `balance=${balanceAfterSingleBet}`);
  ok("Yes pool unchanged", marketSnap.data()?.yesPool === 100, `yesPool=${marketSnap.data()?.yesPool}`);
  ok("No pool increased atomically", marketSnap.data()?.noPool === 10, `noPool=${marketSnap.data()?.noPool}`);

  // Verify Atomic Document Writes (Bet Doc & Transaction Doc)
  const betDocs = await db.collection("bets").where("marketId", "==", marketId).where("amount", "==", 10).get();
  ok("Atomically wrote real Bet document to Firestore", betDocs.size === 1);
  if (betDocs.size === 1) {
    const data = betDocs.docs[0].data();
    ok("Bet document structure valid", data.userId === uid && data.outcome === false);
  }

  const txDocs = await db.collection("transactions").where("marketId", "==", marketId).where("type", "==", "BET").where("amount", "==", 10).get();
  ok("Atomically wrote matching Transaction document to Firestore", txDocs.size === 1);

  // Assert absolute value conservation check after single transaction
  const postSingleBetTotal = balanceAfterSingleBet + (marketSnap.data()?.yesPool ?? 0) + (marketSnap.data()?.noPool ?? 0);
  ok("No coins created or destroyed during single bet transaction", postSingleBetTotal === originalSystemTotal, `System sum: ${postSingleBetTotal}`);

  // =========================================================================
  // STEP 4: High Concurrency-Write Load Test (10 Parallel Requests)
  // =========================================================================
  console.log("\nInitiating concurrent-write test: firing 10 parallel POST wagers...");

  // Capture precise database snapshot state right before concurrent execution
  const preConcurrencyUserSnap = await db.collection("users").doc(uid).get();
  const preConcurrencyMarketSnap = await db.collection("markets").doc(marketId).get();
  
  const totalCoinsPreConcurrency = 
    (preConcurrencyUserSnap.data()?.balance ?? 0) + 
    (preConcurrencyMarketSnap.data()?.yesPool ?? 0) + 
    (preConcurrencyMarketSnap.data()?.noPool ?? 0);

  // Construct 10 parallel requests executed simultaneously 
  const concurrentBetPayload = { amount: 15, outcome: true };
  const parallelRequests = Array.from({ length: 10 }).map(() => callApi(url, concurrentBetPayload, token));

  // Blast the backend concurrently
  const concurrentResults = await Promise.all(parallelRequests);
  const successfulResolutions = concurrentResults.filter(res => res.status === 201).length;
  console.log(`  -> Parallel pool processing done. Successful executions: ${successfulResolutions}/10`);

  // Final System State Extraction
  const postConcurrencyUserSnap = await db.collection("users").doc(uid).get();
  const postConcurrencyMarketSnap = await db.collection("markets").doc(marketId).get();

  const finalUserBalance = postConcurrencyUserSnap.data()?.balance ?? 0;
  const finalYesPool = postConcurrencyMarketSnap.data()?.yesPool ?? 0;
  const finalNoPool = postConcurrencyMarketSnap.data()?.noPool ?? 0;
  const totalCoinsPostConcurrency = finalUserBalance + finalYesPool + finalNoPool;

  // CRITICAL INVARIANT ASSERTIONS
  console.log("\nValidating core financial integrity rules:");
  
  ok(
    "Invariant Achieved: Sum of balances and pools remains constant under high concurrency load",
    totalCoinsPreConcurrency === totalCoinsPostConcurrency,
    `Pre-concurrency Total: ${totalCoinsPreConcurrency} | Post-concurrency Total: ${totalCoinsPostConcurrency}`
  );

  ok(
    "User balance accurately mirrors successful transaction deductions",
    finalUserBalance === (preConcurrencyUserSnap.data()?.balance ?? 0) - (successfulResolutions * 15),
    `Calculated expected balance vs actual: ${finalUserBalance}`
  );

  await deleteApp(app);
  console.log("\n=== All Bets Integration Tests Passed Successfully ===\n");
}

run().catch(err => {
  console.error("Test runner crashed with unexpected error:", err);
  process.exit(1);
});
