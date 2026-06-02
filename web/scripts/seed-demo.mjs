// Seed BetBat with demo data for live walkthroughs.
//
// Creates 3 users, 1 group, and 5 markets that span every status the UI
// needs to show: OPEN-expiring-soon, OPEN-week, VOTING, RESOLVED, DISPUTED.
// All IDs are deterministic so running the script twice is a no-op.
//
// Safety:
//   • By default, refuses to run unless FIRESTORE_EMULATOR_HOST is set.
//   • --prod overrides that, but additionally requires
//     --i-understand-this-writes-to-production. Two flags = intentional.
//
// Usage:
//   firebase emulators:start --only firestore,auth --project betbat-98ead
//   FIRESTORE_EMULATOR_HOST=localhost:8080 \
//   FIREBASE_AUTH_EMULATOR_HOST=localhost:9099 \
//   node web/scripts/seed-demo.mjs
//
//   # Production (use with extreme care):
//   FIREBASE_SERVICE_ACCOUNT_JSON_B64=... \
//   node web/scripts/seed-demo.mjs --prod --i-understand-this-writes-to-production

import { initializeApp, deleteApp, cert } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore, FieldValue, Timestamp } from "firebase-admin/firestore";

const PROJECT_ID = "betbat-98ead";
const args = new Set(process.argv.slice(2));
const isEmulator = !!process.env.FIRESTORE_EMULATOR_HOST;
const isProd = args.has("--prod");

if (isProd && !args.has("--i-understand-this-writes-to-production")) {
  console.error(
    "REFUSED: --prod requires --i-understand-this-writes-to-production " +
      "to confirm you intend to seed the production project.",
  );
  process.exit(1);
}

if (!isEmulator && !isProd) {
  console.error(
    "REFUSED: FIRESTORE_EMULATOR_HOST is not set and --prod was not passed. " +
      "Either start the emulator (firebase emulators:start --only firestore,auth) " +
      "or pass --prod --i-understand-this-writes-to-production.",
  );
  process.exit(1);
}

const appOptions = { projectId: PROJECT_ID };
if (isProd) {
  const b64 = process.env.FIREBASE_SERVICE_ACCOUNT_JSON_B64;
  if (!b64) {
    console.error(
      "REFUSED: --prod requires FIREBASE_SERVICE_ACCOUNT_JSON_B64 env var.",
    );
    process.exit(1);
  }
  const json = JSON.parse(Buffer.from(b64, "base64").toString("utf-8"));
  appOptions.credential = cert(json);
}

const app = initializeApp(appOptions);
const auth = getAuth(app);
const db = getFirestore(app);

// ----------------------------------------------------------------------
// Demo data — deterministic for idempotence.
// ----------------------------------------------------------------------

const DEMO_USERS = [
  { id: "demo-alex",  username: "Alex",  balance: 1100, avatarUrl: "" },
  { id: "demo-jordan", username: "Jordan", balance:  920, avatarUrl: "" },
  { id: "demo-riley",  username: "Riley",  balance: 1080, avatarUrl: "" },
];

const DEMO_GROUP = {
  id: "demo-group-friends",
  name: "College Friends",
  inviteCode: "FRIENDS1",
  creatorId: "demo-alex",
  memberIds: ["demo-alex", "demo-jordan", "demo-riley"],
};

// Five markets, one per lifecycle state, all in the demo group.
// Pool totals + balances above are pre-computed to match these bet flows.
const DEMO_MARKETS = [
  {
    id: "demo-market-soon",
    status: "OPEN",
    question: "Will Maya finish her thesis by Friday?",
    winCondition: "Maya submits her thesis before Friday 11:59pm",
    loseCondition: "Maya does not submit by Friday 11:59pm",
    creatorId: "demo-alex",
    deadlineOffsetMs: 60_000, // 1 minute — good for live demo of countdown
    bets: [
      { userId: "demo-alex",   outcome: true,  amount: 50 },
      { userId: "demo-jordan", outcome: true,  amount: 30 },
      { userId: "demo-riley",  outcome: false, amount: 40 },
    ],
  },
  {
    id: "demo-market-week",
    status: "OPEN",
    question: "Will the Lakers beat the Warriors this weekend?",
    winCondition: "Lakers win Sunday's game",
    loseCondition: "Warriors win or Lakers don't play",
    creatorId: "demo-jordan",
    deadlineOffsetMs: 7 * 24 * 60 * 60 * 1000, // 7 days
    bets: [
      { userId: "demo-alex",   outcome: false, amount: 25 },
      { userId: "demo-jordan", outcome: true,  amount: 80 },
      { userId: "demo-riley",  outcome: true,  amount: 60 },
    ],
  },
  {
    id: "demo-market-voting",
    status: "VOTING",
    question: "Did it rain in LA last Saturday?",
    winCondition: "Measurable rain recorded downtown LA",
    loseCondition: "No measurable rain",
    creatorId: "demo-riley",
    deadlineOffsetMs: -60 * 60 * 1000, // 1h past
    votingStartedOffsetMs: -50 * 60 * 1000, // 50min past
    bets: [
      { userId: "demo-alex",   outcome: false, amount: 40 },
      { userId: "demo-jordan", outcome: true,  amount: 50 },
      { userId: "demo-riley",  outcome: true,  amount: 30 },
    ],
    voteYesCount: 1,
    voteNoCount: 0,
    votes: [{ userId: "demo-alex", outcome: true }],
  },
  {
    id: "demo-market-resolved",
    status: "RESOLVED",
    question: "Did the Eagles win Super Bowl LX?",
    winCondition: "Eagles lifted the Lombardi trophy",
    loseCondition: "Eagles did not win",
    creatorId: "demo-alex",
    deadlineOffsetMs: -7 * 24 * 60 * 60 * 1000, // 7d past
    votingStartedOffsetMs: -6 * 24 * 60 * 60 * 1000,
    bets: [
      // yesPool 100, noPool 50, total 150, winning side YES
      { userId: "demo-alex",   outcome: true,  amount: 70 }, // payout 105
      { userId: "demo-jordan", outcome: true,  amount: 30 }, // payout 45
      { userId: "demo-riley",  outcome: false, amount: 50 }, // loses
    ],
    resolvedOutcome: true,
    voteYesCount: 2,
    voteNoCount: 0,
    votes: [
      { userId: "demo-alex", outcome: true },
      { userId: "demo-jordan", outcome: true },
    ],
    // Payouts already credited (note: starting balances above account for these)
    payouts: [
      { userId: "demo-alex",   amount: 105 },
      { userId: "demo-jordan", amount:  45 },
    ],
  },
  {
    id: "demo-market-disputed",
    status: "DISPUTED",
    question: "Will Mike finish the whole pizza in 10 minutes?",
    winCondition: "Mike eats every slice within 10 min",
    loseCondition: "At least one slice remains",
    creatorId: "demo-jordan",
    deadlineOffsetMs: -3 * 24 * 60 * 60 * 1000, // 3d past
    votingStartedOffsetMs: -2.5 * 24 * 60 * 60 * 1000,
    bets: [
      // no supermajority within 48h → DISPUTED, all stakes refunded
      { userId: "demo-alex",   outcome: true,  amount: 20 },
      { userId: "demo-riley",  outcome: false, amount: 25 },
    ],
    voteYesCount: 0,
    voteNoCount: 0,
    refunds: [
      { userId: "demo-alex",  amount: 20 },
      { userId: "demo-riley", amount: 25 },
    ],
  },
];

// ----------------------------------------------------------------------
// Seeders
// ----------------------------------------------------------------------

async function seedUsers() {
  for (const u of DEMO_USERS) {
    // Mint an Auth account so the user can sign in (emulator: no password).
    try {
      await auth.createUser({ uid: u.id, displayName: u.username });
    } catch (err) {
      if (err.code !== "auth/uid-already-exists") throw err;
    }

    await db.collection("users").doc(u.id).set(
      {
        username: u.username,
        avatarUrl: u.avatarUrl,
        balance: u.balance,
        groupIds: [DEMO_GROUP.id],
        created_at: FieldValue.serverTimestamp(),
      },
      { merge: true },
    );
  }
  console.log(`  ✓ ${DEMO_USERS.length} users seeded`);
}

async function seedGroup() {
  await db.collection("groups").doc(DEMO_GROUP.id).set({
    name: DEMO_GROUP.name,
    inviteCode: DEMO_GROUP.inviteCode,
    memberCount: DEMO_GROUP.memberIds.length,
    openMarketCount: DEMO_MARKETS.filter((m) => m.status === "OPEN").length,
    created_at: FieldValue.serverTimestamp(),
  });

  for (const uid of DEMO_GROUP.memberIds) {
    await db
      .collection("groups")
      .doc(DEMO_GROUP.id)
      .collection("members")
      .doc(uid)
      .set({
        userId: uid,
        role: uid === DEMO_GROUP.creatorId ? "owner" : "member",
        joined_at: FieldValue.serverTimestamp(),
      });
  }

  await db.collection("invites").doc(DEMO_GROUP.inviteCode).set({
    groupId: DEMO_GROUP.id,
    groupName: DEMO_GROUP.name,
  });

  console.log(
    `  ✓ group "${DEMO_GROUP.name}" + ${DEMO_GROUP.memberIds.length} members + invite seeded`,
  );
}

function offset(ms) {
  return Timestamp.fromMillis(Date.now() + ms);
}

async function seedMarkets() {
  for (const m of DEMO_MARKETS) {
    const yesPool = m.bets
      .filter((b) => b.outcome === true)
      .reduce((s, b) => s + b.amount, 0);
    const noPool = m.bets
      .filter((b) => b.outcome === false)
      .reduce((s, b) => s + b.amount, 0);

    const marketDoc = {
      groupId: DEMO_GROUP.id,
      creatorId: m.creatorId,
      question: m.question,
      winCondition: m.winCondition,
      loseCondition: m.loseCondition,
      status: m.status,
      deadline: offset(m.deadlineOffsetMs),
      yesPool,
      noPool,
      voteYesCount: m.voteYesCount ?? 0,
      voteNoCount: m.voteNoCount ?? 0,
      created_at: FieldValue.serverTimestamp(),
    };
    if (m.votingStartedOffsetMs !== undefined) {
      marketDoc.votingStartedAt = offset(m.votingStartedOffsetMs);
    }
    if (m.resolvedOutcome !== undefined) {
      marketDoc.resolvedOutcome = m.resolvedOutcome;
    }

    await db.collection("markets").doc(m.id).set(marketDoc);

    // Bets — deterministic ID: marketId_userId
    for (const b of m.bets) {
      await db.collection("bets").doc(`${m.id}_${b.userId}`).set({
        marketId: m.id,
        userId: b.userId,
        outcome: b.outcome,
        amount: b.amount,
        placed_at: FieldValue.serverTimestamp(),
      });
      await db.collection("transactions").doc(`${m.id}_${b.userId}_BET`).set({
        userId: b.userId,
        marketId: m.id,
        type: "BET",
        amount: b.amount,
        created_at: FieldValue.serverTimestamp(),
      });
    }

    // Votes (for VOTING + RESOLVED)
    for (const v of m.votes ?? []) {
      await db.collection("votes").doc(`${m.id}_${v.userId}`).set({
        marketId: m.id,
        userId: v.userId,
        outcome: v.outcome,
        created_at: FieldValue.serverTimestamp(),
      });
    }

    // Payouts (for RESOLVED)
    for (const p of m.payouts ?? []) {
      await db
        .collection("transactions")
        .doc(`${m.id}_${p.userId}_PAYOUT`)
        .set({
          userId: p.userId,
          marketId: m.id,
          type: "PAYOUT",
          amount: p.amount,
          created_at: FieldValue.serverTimestamp(),
        });
    }

    // Refunds (for DISPUTED)
    for (const r of m.refunds ?? []) {
      await db
        .collection("transactions")
        .doc(`${m.id}_${r.userId}_REFUND`)
        .set({
          userId: r.userId,
          marketId: m.id,
          type: "REFUND",
          amount: r.amount,
          created_at: FieldValue.serverTimestamp(),
        });
    }
  }
  console.log(`  ✓ ${DEMO_MARKETS.length} markets + bets + votes + transactions seeded`);
}

async function run() {
  console.log("\n=== BetBat demo seed ===");
  console.log(`  target: ${isProd ? "PRODUCTION" : "emulator"}`);
  console.log(`  project: ${PROJECT_ID}\n`);

  await seedUsers();
  await seedGroup();
  await seedMarkets();

  console.log("\nDone. Recommended demo path:");
  console.log("  1. Sign in as Alex (or any demo user via Auth emulator UI).");
  console.log("  2. Open group 'College Friends'.");
  console.log("  3. Show OPEN market 'Will Maya finish her thesis by Friday?' (1-min deadline) — wait + trigger voting live.");
  console.log("  4. Show RESOLVED market (Eagles Super Bowl) for payout view.");
  console.log("  5. Show DISPUTED market (pizza) for refund view.");
  console.log("");

  await deleteApp(app);
}

run().catch((err) => {
  console.error("Seed failed:", err);
  process.exit(2);
});
