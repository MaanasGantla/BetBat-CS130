// Concurrent-bets latency benchmark for QAS-1:
//   "bet placement transaction p95 < 500ms with 50 concurrent bettors"
//   (BetBat design doc §6)
//
// Method
//   • Seeds 1 group + 101 users (1 creator + 100 bettors) against the emulators.
//   • Mints an ID token per user via the Auth emulator.
//   • Warm-up: 3 sequential bets so Turbopack route-compile cost is paid before
//     the timed batches.
//   • Per N in {10, 50, 100}: creates a fresh market (so bet → pool contention
//     starts clean), fires N parallel POSTs to /api/v1/markets/:id/bets, records
//     per-request latency. Reports p50 / p95 / p99 / min / max / mean / throughput.
//
// Caveats (mirrored in PERFORMANCE.md):
//   • Emulator does pessimistic locking on hot docs; production Firestore uses
//     optimistic concurrency. Contention behavior is NOT directly comparable.
//   • Localhost loopback eliminates real network latency.
//   • All bets in a batch hit the SAME market doc — the worst-case contention
//     pattern. Real usage spreads bets across multiple markets.
//
// Prerequisites:
//   • `firebase emulators:start --only firestore,auth` running
//   • `FIRESTORE_EMULATOR_HOST=localhost:8080 FIREBASE_AUTH_EMULATOR_HOST=localhost:9099 npm run dev` in web/ on :3000

import { initializeApp, deleteApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore, FieldValue } from "firebase-admin/firestore";

const API_BASE = "http://localhost:3000/api/v1";
const PROJECT_ID = "betbat-98ead";
const FIRESTORE_HOST = "localhost:8080";
const AUTH_HOST = "localhost:9099";
const BATCHES = [10, 50, 100];
const WARMUP_BETS = 3;
const STARTING_BALANCE = 100_000;
const BET_AMOUNT = 1;

process.env.FIRESTORE_EMULATOR_HOST = FIRESTORE_HOST;
process.env.FIREBASE_AUTH_EMULATOR_HOST = AUTH_HOST;

const app = initializeApp({ projectId: PROJECT_ID });
const auth = getAuth(app);
const db = getFirestore(app);

async function mintIdToken(uid) {
  const customToken = await auth.createCustomToken(uid);
  const res = await fetch(
    `http://${AUTH_HOST}/identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=fake-api-key`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: customToken, returnSecureToken: true }),
    },
  );
  if (!res.ok) throw new Error(`token exchange failed: ${res.status}`);
  return (await res.json()).idToken;
}

async function seedUsersAndGroup(userCount) {
  const runId = Date.now();
  const groupId = `perf-group-${runId}`;
  const userIds = Array.from({ length: userCount }, (_, i) => `perf-user-${runId}-${i}`);

  await db.collection("groups").doc(groupId).set({
    name: "Perf Group",
    inviteCode: `PERF${runId.toString().slice(-4)}`,
    memberCount: userCount,
    openMarketCount: 0,
    created_at: FieldValue.serverTimestamp(),
  });

  for (const uid of userIds) {
    await Promise.all([
      db.collection("users").doc(uid).set({
        username: `perf-${uid.slice(-4)}`,
        avatarUrl: "",
        balance: STARTING_BALANCE,
        groupIds: [groupId],
        created_at: FieldValue.serverTimestamp(),
      }),
      db.collection("groups").doc(groupId).collection("members").doc(uid).set({
        userId: uid,
        role: "member",
        joined_at: FieldValue.serverTimestamp(),
      }),
    ]);
  }

  const creatorId = userIds[0];
  const creatorToken = await mintIdToken(creatorId);
  const tokens = await Promise.all(userIds.slice(1).map(mintIdToken));
  return { groupId, creatorToken, tokens };
}

async function createMarket(groupId, creatorToken, label) {
  const res = await fetch(`${API_BASE}/markets`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${creatorToken}` },
    body: JSON.stringify({
      groupId,
      question: `Perf market ${label}?`,
      winCondition: "YES",
      loseCondition: "NO",
      deadline: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
      openingStake: 100,
      creatorOutcome: true,
    }),
  });
  if (!res.ok) {
    throw new Error(`market create failed: ${res.status} ${await res.text()}`);
  }
  return (await res.json()).id;
}

async function placeBet(marketId, token) {
  const t0 = performance.now();
  const res = await fetch(`${API_BASE}/markets/${marketId}/bets`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ outcome: Math.random() < 0.5, amount: BET_AMOUNT }),
  });
  const ms = performance.now() - t0;
  return { ms, status: res.status };
}

function pct(sorted, p) {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[Math.max(0, idx)];
}

function stats(samples) {
  const sorted = [...samples].sort((a, b) => a - b);
  const sum = samples.reduce((a, b) => a + b, 0);
  return {
    n: samples.length,
    min: Math.round(sorted[0] ?? 0),
    p50: Math.round(pct(sorted, 50)),
    p95: Math.round(pct(sorted, 95)),
    p99: Math.round(pct(sorted, 99)),
    max: Math.round(sorted[sorted.length - 1] ?? 0),
    mean: samples.length ? Math.round(sum / samples.length) : 0,
  };
}

async function run() {
  console.log("\n=== Concurrent-bets latency benchmark ===\n");
  console.log(`API: ${API_BASE}`);
  console.log(`Firestore emulator: ${FIRESTORE_HOST}`);
  console.log(`Auth emulator: ${AUTH_HOST}\n`);

  console.log("Seeding 1 group + 101 users...");
  const { groupId, creatorToken, tokens } = await seedUsersAndGroup(101);
  console.log(`  group: ${groupId}`);
  console.log(`  tokens minted: ${tokens.length}\n`);

  console.log(`Warm-up: ${WARMUP_BETS} sequential bets to pay route-compile cost...`);
  const warmupMarket = await createMarket(groupId, creatorToken, "warmup");
  for (let i = 0; i < WARMUP_BETS; i++) {
    const { ms, status } = await placeBet(warmupMarket, tokens[i]);
    console.log(`  warmup ${i + 1}: ${Math.round(ms)}ms status=${status}`);
  }
  console.log("");

  const results = [];

  for (const N of BATCHES) {
    if (N > tokens.length) {
      console.log(`Skipping N=${N} (only ${tokens.length} bettor tokens)`);
      continue;
    }
    const marketId = await createMarket(groupId, creatorToken, `N${N}`);
    console.log(`Running N=${N} concurrent bets on market ${marketId}...`);
    const batch = tokens.slice(0, N);
    const wallStart = performance.now();
    const settled = await Promise.all(batch.map((tok) => placeBet(marketId, tok)));
    const wallMs = performance.now() - wallStart;

    const successes = settled.filter((r) => r.status === 200 || r.status === 201);
    const failures = settled.filter((r) => r.status !== 200 && r.status !== 201);
    const s = stats(successes.map((r) => r.ms));
    const throughput = (successes.length / (wallMs / 1000)).toFixed(1);

    console.log(
      `  N=${N}: ok=${successes.length} fail=${failures.length}  ` +
        `p50=${s.p50}ms p95=${s.p95}ms p99=${s.p99}ms  min=${s.min} max=${s.max} mean=${s.mean}  ` +
        `wall=${Math.round(wallMs)}ms throughput=${throughput}/s`,
    );

    results.push({
      N,
      ...s,
      ok: successes.length,
      fail: failures.length,
      wallMs: Math.round(wallMs),
      throughput,
    });
  }

  console.log("\n=== Summary ===");
  console.log("N\tok/fail\tp50\tp95\tp99\tmean\twall\tthroughput");
  for (const r of results) {
    console.log(
      `${r.N}\t${r.ok}/${r.fail}\t${r.p50}\t${r.p95}\t${r.p99}\t${r.mean}\t${r.wallMs}\t${r.throughput}/s`,
    );
  }

  const target = results.find((r) => r.N === 50);
  if (target) {
    const meets = target.p95 < 500;
    console.log(
      `\nQAS-1 (p95 < 500ms at N=50): ${meets ? "PASS" : "FAIL"} (measured p95=${target.p95}ms)`,
    );
  }

  await deleteApp(app);
  process.exit(0);
}

run().catch((err) => {
  console.error("benchmark crashed:", err);
  process.exit(2);
});
