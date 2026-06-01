// onSnapshot propagation latency benchmark for QAS-2:
//   "new market appears in the feed for all members within 2 seconds"
//   (BetBat design doc §6, Issue #11 AC)
//
// Method
//   • Web-SDK client (signed in as a real group member via Auth emulator)
//     subscribes to markets/{groupId} via onSnapshot.
//   • Waits for the initial snapshot ("warm"), then Admin SDK writes a new market.
//   • t0 = write-ack, t1 = onSnapshot fires with the new doc visible.
//     latency = t1 - t0.
//   • Repeats N times across fresh groups and reports stats.
//
// Caveats:
//   • Emulator runs in-process; loopback is sub-network latency.
//   • Production Firestore listener fan-out has variable latency by region/load.
//   • Numbers here are a FLOOR.
//
// Prerequisites:
//   • `firebase emulators:start --only firestore,auth` running

import { initializeApp as adminInit, deleteApp as adminDelete } from "firebase-admin/app";
import { getAuth as adminAuth } from "firebase-admin/auth";
import { getFirestore as adminFirestore, FieldValue } from "firebase-admin/firestore";
import { initializeApp as clientInit, deleteApp as clientDelete } from "firebase/app";
import {
  getAuth as clientGetAuth,
  connectAuthEmulator,
  signInWithCustomToken,
} from "firebase/auth";
import {
  getFirestore as clientFirestore,
  connectFirestoreEmulator,
  collection,
  query,
  where,
  onSnapshot,
} from "firebase/firestore";

const PROJECT_ID = "betbat-98ead";
const FIRESTORE_HOST = "localhost";
const FIRESTORE_PORT = 8080;
const AUTH_HOST = "localhost";
const AUTH_PORT = 9099;
const ITERATIONS = 10;

process.env.FIRESTORE_EMULATOR_HOST = `${FIRESTORE_HOST}:${FIRESTORE_PORT}`;
process.env.FIREBASE_AUTH_EMULATOR_HOST = `${AUTH_HOST}:${AUTH_PORT}`;

const admin = adminInit({ projectId: PROJECT_ID });
const adb = adminFirestore(admin);
const aauth = adminAuth(admin);

const client = clientInit({ projectId: PROJECT_ID, apiKey: "fake-api-key" });
const cdb = clientFirestore(client);
const cauth = clientGetAuth(client);
connectFirestoreEmulator(cdb, FIRESTORE_HOST, FIRESTORE_PORT);
connectAuthEmulator(cauth, `http://${AUTH_HOST}:${AUTH_PORT}`, { disableWarnings: true });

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
    min: Math.round(sorted[0]),
    p50: Math.round(pct(sorted, 50)),
    p95: Math.round(pct(sorted, 95)),
    max: Math.round(sorted[sorted.length - 1]),
    mean: Math.round(sum / samples.length),
  };
}

async function seedMember(groupId, uid) {
  await adb.collection("users").doc(uid).set({
    username: `perf-${uid.slice(-4)}`,
    avatarUrl: "",
    balance: 1000,
    groupIds: [groupId],
    created_at: FieldValue.serverTimestamp(),
  });
  await adb.collection("groups").doc(groupId).set({
    name: "Perf snap group",
    inviteCode: `SNAP${groupId.slice(-4)}`,
    memberCount: 1,
    openMarketCount: 0,
    created_at: FieldValue.serverTimestamp(),
  });
  await adb.collection("groups").doc(groupId).collection("members").doc(uid).set({
    userId: uid,
    role: "member",
    joined_at: FieldValue.serverTimestamp(),
  });
}

async function signInAs(uid) {
  const customToken = await aauth.createCustomToken(uid);
  await signInWithCustomToken(cauth, customToken);
}

async function measureOnce(groupId, iter) {
  const q = query(collection(cdb, "markets"), where("groupId", "==", groupId));

  return new Promise((resolve, reject) => {
    let warm = false;
    let writeAckTs = 0;
    const targetField = `iter-${iter}`;
    const timeout = setTimeout(() => {
      unsub();
      reject(new Error(`iter ${iter}: timed out after 10s`));
    }, 10_000);

    const unsub = onSnapshot(
      q,
      (snap) => {
        if (!warm) {
          warm = true;
          adb
            .collection("markets")
            .add({
              groupId,
              creatorId: "perf-creator",
              question: targetField,
              winCondition: "Y",
              loseCondition: "N",
              deadline: FieldValue.serverTimestamp(),
              status: "OPEN",
              yesPool: 0,
              noPool: 0,
              created_at: FieldValue.serverTimestamp(),
            })
            .then(() => {
              writeAckTs = performance.now();
            })
            .catch((err) => {
              clearTimeout(timeout);
              unsub();
              reject(err);
            });
          return;
        }
        const visible = snap.docs.some((d) => d.data().question === targetField);
        if (visible && writeAckTs > 0) {
          const latency = performance.now() - writeAckTs;
          clearTimeout(timeout);
          unsub();
          resolve(latency);
        }
      },
      (err) => {
        clearTimeout(timeout);
        reject(err);
      },
    );
  });
}

async function run() {
  console.log("\n=== onSnapshot propagation latency benchmark ===\n");
  console.log(`Firestore emulator: ${FIRESTORE_HOST}:${FIRESTORE_PORT}`);
  console.log(`Auth emulator: ${AUTH_HOST}:${AUTH_PORT}`);
  console.log(`Iterations: ${ITERATIONS}\n`);

  const runId = Date.now();
  const samples = [];

  for (let i = 0; i < ITERATIONS; i++) {
    const groupId = `perf-snap-${runId}-${i}`;
    const uid = `perf-watcher-${runId}-${i}`;
    await seedMember(groupId, uid);
    await signInAs(uid);
    const ms = await measureOnce(groupId, i);
    samples.push(ms);
    console.log(`  iter ${i + 1}/${ITERATIONS}: ${Math.round(ms)}ms`);
  }

  const s = stats(samples);
  console.log("\n=== Summary ===");
  console.log(
    `n=${s.n}  min=${s.min}ms  p50=${s.p50}ms  p95=${s.p95}ms  max=${s.max}ms  mean=${s.mean}ms`,
  );

  const meets = s.p95 < 2000;
  console.log(`\nQAS-2 (p95 < 2000ms): ${meets ? "PASS" : "FAIL"} (measured p95=${s.p95}ms)`);

  await Promise.all([adminDelete(admin), clientDelete(client)]);
  process.exit(0);
}

run().catch((err) => {
  console.error("benchmark crashed:", err);
  process.exit(2);
});
