// Firestore security rules unit tests.
//
// Requires the Firestore emulator running on localhost:8080. Run with:
//   firebase emulators:start --only firestore
//   npm run test:rules
//
// Tests load the rules file from the repo root and exercise every collection
// in firestore.rules against authenticated, unauthenticated, and member /
// non-member contexts.

import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";
import { readFileSync } from "fs";
import { resolve } from "path";
import {
  collection,
  doc,
  getDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  addDoc,
} from "firebase/firestore";
import { describe, test, beforeAll, afterAll, afterEach } from "vitest";

const PROJECT_ID = "betbat-rules-test";

let env: RulesTestEnvironment;

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      rules: readFileSync(resolve(__dirname, "../../../firestore.rules"), "utf8"),
      host: "localhost",
      port: 8080,
    },
  });
});

afterEach(async () => {
  await env.clearFirestore();
});

afterAll(async () => {
  await env.cleanup();
});

function authed(uid: string) {
  return env.authenticatedContext(uid).firestore();
}

function unauthed() {
  return env.unauthenticatedContext().firestore();
}

// Seed test fixtures with rules disabled so tests start from a known state.
async function seed(fn: (db: ReturnType<RulesTestEnvironment["authenticatedContext"]>) => Promise<void>) {
  await env.withSecurityRulesDisabled(async (ctx) => {
    // The signature here is awkward — withSecurityRulesDisabled gives us a
    // context whose firestore() bypasses rules. Cast to keep TS happy.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await fn(ctx as any);
  });
}

describe("users/{userId}", () => {
  test("owner can read own user doc", async () => {
    await seed(async (ctx) => {
      await setDoc(doc(ctx.firestore(), "users/alice"), { username: "Alice", balance: 1000 });
    });
    await assertSucceeds(getDoc(doc(authed("alice"), "users/alice")));
  });

  test("user cannot read another user's doc", async () => {
    await seed(async (ctx) => {
      await setDoc(doc(ctx.firestore(), "users/alice"), { username: "Alice", balance: 1000 });
    });
    await assertFails(getDoc(doc(authed("bob"), "users/alice")));
  });

  test("unauthenticated user cannot read any user doc", async () => {
    await seed(async (ctx) => {
      await setDoc(doc(ctx.firestore(), "users/alice"), { username: "Alice", balance: 1000 });
    });
    await assertFails(getDoc(doc(unauthed(), "users/alice")));
  });

  test("user can create their own doc", async () => {
    await assertSucceeds(
      setDoc(doc(authed("alice"), "users/alice"), {
        username: "Alice",
        avatarUrl: "",
        balance: 1000,
        created_at: new Date(),
      }),
    );
  });

  test("user cannot create someone else's doc", async () => {
    await assertFails(
      setDoc(doc(authed("alice"), "users/bob"), { username: "Bob", balance: 1000 }),
    );
  });

  test("user can update non-restricted fields on own doc", async () => {
    await seed(async (ctx) => {
      await setDoc(doc(ctx.firestore(), "users/alice"), { username: "Alice", balance: 1000 });
    });
    await assertSucceeds(
      updateDoc(doc(authed("alice"), "users/alice"), { username: "Alice2" }),
    );
  });

  test("user cannot update balance on own doc", async () => {
    await seed(async (ctx) => {
      await setDoc(doc(ctx.firestore(), "users/alice"), { username: "Alice", balance: 1000 });
    });
    await assertFails(
      updateDoc(doc(authed("alice"), "users/alice"), { balance: 999999 }),
    );
  });

  test("user cannot update created_at on own doc", async () => {
    await seed(async (ctx) => {
      await setDoc(doc(ctx.firestore(), "users/alice"), {
        username: "Alice",
        balance: 1000,
        created_at: new Date(),
      });
    });
    await assertFails(
      updateDoc(doc(authed("alice"), "users/alice"), { created_at: new Date() }),
    );
  });

  test("nobody can delete a user doc", async () => {
    await seed(async (ctx) => {
      await setDoc(doc(ctx.firestore(), "users/alice"), { username: "Alice", balance: 1000 });
    });
    await assertFails(deleteDoc(doc(authed("alice"), "users/alice")));
  });
});

describe("groups/{groupId}", () => {
  test("member can read group doc", async () => {
    await seed(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(doc(db, "groups/g1"), { name: "G1" });
      await setDoc(doc(db, "groups/g1/members/alice"), { userId: "alice" });
    });
    await assertSucceeds(getDoc(doc(authed("alice"), "groups/g1")));
  });

  test("non-member cannot read group doc", async () => {
    await seed(async (ctx) => {
      await setDoc(doc(ctx.firestore(), "groups/g1"), { name: "G1" });
    });
    await assertFails(getDoc(doc(authed("bob"), "groups/g1")));
  });

  test("signed-in user can create a group", async () => {
    await assertSucceeds(
      setDoc(doc(authed("alice"), "groups/g1"), { name: "G1", inviteCode: "ABCD1234" }),
    );
  });

  test("unauthenticated user cannot create a group", async () => {
    await assertFails(
      setDoc(doc(unauthed(), "groups/g1"), { name: "G1", inviteCode: "ABCD1234" }),
    );
  });

  test("nobody can update or delete a group", async () => {
    await seed(async (ctx) => {
      await setDoc(doc(ctx.firestore(), "groups/g1"), { name: "G1" });
    });
    await assertFails(updateDoc(doc(authed("alice"), "groups/g1"), { name: "G1-renamed" }));
    await assertFails(deleteDoc(doc(authed("alice"), "groups/g1")));
  });
});

describe("groups/{groupId}/members/{memberId}", () => {
  test("user can read own membership doc", async () => {
    await seed(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(doc(db, "groups/g1"), { name: "G1" });
      await setDoc(doc(db, "groups/g1/members/alice"), { userId: "alice" });
    });
    await assertSucceeds(getDoc(doc(authed("alice"), "groups/g1/members/alice")));
  });

  test("member can read other members in same group", async () => {
    await seed(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(doc(db, "groups/g1"), { name: "G1" });
      await setDoc(doc(db, "groups/g1/members/alice"), { userId: "alice" });
      await setDoc(doc(db, "groups/g1/members/bob"), { userId: "bob" });
    });
    await assertSucceeds(getDoc(doc(authed("alice"), "groups/g1/members/bob")));
  });

  test("non-member cannot read other members", async () => {
    await seed(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(doc(db, "groups/g1"), { name: "G1" });
      await setDoc(doc(db, "groups/g1/members/bob"), { userId: "bob" });
    });
    await assertFails(getDoc(doc(authed("alice"), "groups/g1/members/bob")));
  });

  test("user can create their own membership", async () => {
    await seed(async (ctx) => {
      await setDoc(doc(ctx.firestore(), "groups/g1"), { name: "G1" });
    });
    await assertSucceeds(
      setDoc(doc(authed("alice"), "groups/g1/members/alice"), {
        userId: "alice",
        role: "member",
        joined_at: new Date(),
      }),
    );
  });

  test("user cannot create someone else's membership", async () => {
    await seed(async (ctx) => {
      await setDoc(doc(ctx.firestore(), "groups/g1"), { name: "G1" });
    });
    await assertFails(
      setDoc(doc(authed("alice"), "groups/g1/members/bob"), { userId: "bob" }),
    );
  });
});

describe("invites/{code}", () => {
  test("unauthenticated user can read an invite", async () => {
    await seed(async (ctx) => {
      await setDoc(doc(ctx.firestore(), "invites/ABCD1234"), { groupId: "g1", groupName: "G1" });
    });
    await assertSucceeds(getDoc(doc(unauthed(), "invites/ABCD1234")));
  });

  test("signed-in user can create an invite", async () => {
    await assertSucceeds(
      setDoc(doc(authed("alice"), "invites/ABCD1234"), { groupId: "g1", groupName: "G1" }),
    );
  });

  test("invites cannot be updated or deleted", async () => {
    await seed(async (ctx) => {
      await setDoc(doc(ctx.firestore(), "invites/ABCD1234"), { groupId: "g1", groupName: "G1" });
    });
    await assertFails(updateDoc(doc(authed("alice"), "invites/ABCD1234"), { groupName: "G1-new" }));
    await assertFails(deleteDoc(doc(authed("alice"), "invites/ABCD1234")));
  });
});

describe("markets/{marketId}", () => {
  test("group member can read a market", async () => {
    await seed(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(doc(db, "groups/g1"), { name: "G1" });
      await setDoc(doc(db, "groups/g1/members/alice"), { userId: "alice" });
      await setDoc(doc(db, "markets/m1"), { groupId: "g1", question: "Q?" });
    });
    await assertSucceeds(getDoc(doc(authed("alice"), "markets/m1")));
  });

  test("non-member cannot read a market", async () => {
    await seed(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(doc(db, "groups/g1"), { name: "G1" });
      await setDoc(doc(db, "markets/m1"), { groupId: "g1", question: "Q?" });
    });
    await assertFails(getDoc(doc(authed("bob"), "markets/m1")));
  });

  test("no client can write to markets", async () => {
    await assertFails(
      setDoc(doc(authed("alice"), "markets/m1"), { groupId: "g1", question: "Q?" }),
    );
    await assertFails(addDoc(collection(authed("alice"), "markets"), { groupId: "g1" }));
  });
});

// Helper: seed a market + its group + alice's membership so the tightened
// bets/votes read rules (which do `get(market).data.groupId` + isGroupMember)
// can resolve cleanly. Without the market doc, `get()` returns null and the
// rule eval throws.
async function seedMarketWithMember(marketId: string, groupId: string, memberUid: string) {
  await seed(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, `markets/${marketId}`), { groupId, status: "OPEN" });
    await setDoc(doc(db, `groups/${groupId}`), { name: "G" });
    await setDoc(doc(db, `groups/${groupId}/members/${memberUid}`), { userId: memberUid });
  });
}

describe("bets/{betId}", () => {
  test("signed-in member can read a bet on their group's market", async () => {
    await seedMarketWithMember("m1", "g1", "alice");
    await seed(async (ctx) => {
      await setDoc(doc(ctx.firestore(), "bets/b1"), { marketId: "m1", userId: "alice" });
    });
    await assertSucceeds(getDoc(doc(authed("alice"), "bets/b1")));
  });

  test("signed-in non-member cannot read a bet on another group's market", async () => {
    await seedMarketWithMember("m1", "g1", "alice");
    await seed(async (ctx) => {
      await setDoc(doc(ctx.firestore(), "bets/b1"), { marketId: "m1", userId: "alice" });
    });
    await assertFails(getDoc(doc(authed("bob"), "bets/b1")));
  });

  test("unauthenticated user cannot read a bet", async () => {
    await seedMarketWithMember("m1", "g1", "alice");
    await seed(async (ctx) => {
      await setDoc(doc(ctx.firestore(), "bets/b1"), { marketId: "m1", userId: "alice" });
    });
    await assertFails(getDoc(doc(unauthed(), "bets/b1")));
  });

  test("no client can write to bets", async () => {
    await assertFails(
      setDoc(doc(authed("alice"), "bets/b1"), { marketId: "m1", userId: "alice", amount: 50 }),
    );
  });
});

describe("votes/{voteId}", () => {
  test("signed-in member can read a vote on their group's market", async () => {
    await seedMarketWithMember("m1", "g1", "alice");
    await seed(async (ctx) => {
      await setDoc(doc(ctx.firestore(), "votes/v1"), { marketId: "m1", userId: "alice", outcome: true });
    });
    await assertSucceeds(getDoc(doc(authed("alice"), "votes/v1")));
  });

  test("signed-in non-member cannot read a vote on another group's market", async () => {
    await seedMarketWithMember("m1", "g1", "alice");
    await seed(async (ctx) => {
      await setDoc(doc(ctx.firestore(), "votes/v1"), { marketId: "m1", userId: "alice", outcome: true });
    });
    await assertFails(getDoc(doc(authed("bob"), "votes/v1")));
  });

  test("unauthenticated user cannot read a vote", async () => {
    await seedMarketWithMember("m1", "g1", "alice");
    await seed(async (ctx) => {
      await setDoc(doc(ctx.firestore(), "votes/v1"), { marketId: "m1", userId: "alice", outcome: true });
    });
    await assertFails(getDoc(doc(unauthed(), "votes/v1")));
  });

  test("no client can write to votes", async () => {
    await assertFails(
      setDoc(doc(authed("alice"), "votes/v1"), { marketId: "m1", userId: "alice", outcome: true }),
    );
  });
});

describe("transactions/{txId}", () => {
  test("owner can read own transaction", async () => {
    await seed(async (ctx) => {
      await setDoc(doc(ctx.firestore(), "transactions/t1"), {
        userId: "alice",
        marketId: "m1",
        type: "BET",
        amount: 50,
      });
    });
    await assertSucceeds(getDoc(doc(authed("alice"), "transactions/t1")));
  });

  test("user cannot read another user's transaction", async () => {
    await seed(async (ctx) => {
      await setDoc(doc(ctx.firestore(), "transactions/t1"), {
        userId: "alice",
        marketId: "m1",
        type: "BET",
        amount: 50,
      });
    });
    await assertFails(getDoc(doc(authed("bob"), "transactions/t1")));
  });

  test("unauthenticated user cannot read any transaction", async () => {
    await seed(async (ctx) => {
      await setDoc(doc(ctx.firestore(), "transactions/t1"), {
        userId: "alice",
        marketId: "m1",
        type: "BET",
        amount: 50,
      });
    });
    await assertFails(getDoc(doc(unauthed(), "transactions/t1")));
  });

  test("no client can write to transactions", async () => {
    await assertFails(
      setDoc(doc(authed("alice"), "transactions/t1"), {
        userId: "alice",
        marketId: "m1",
        type: "BET",
        amount: 50,
      }),
    );
  });
});
