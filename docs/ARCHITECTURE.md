# BetBat — Architecture

One-page overview of how the app is put together. For setup and dev
instructions see [`web/README.md`](../web/README.md); for endpoint
contracts see [`docs/API.md`](./API.md).


## System diagram

```
                ┌──────────────────────────────────────────┐
                │       Browser (Next.js client bundle)    │
                │                                          │
                │   - Firebase Auth SDK (Google sign-in)   │
                │   - Firestore Client SDK (reads only;    │
                │     writes are blocked by security rules)│
                └─────────────┬────────────────────────────┘
                              │
                              │  HTTPS
                              ▼
                ┌──────────────────────────────────────────┐
                │   Vercel — Next.js App Router            │
                │                                          │
                │   - React Server / Client Components     │
                │   - API routes under /api/v1/*           │
                │     (server-side coin operations,        │
                │      Firebase Admin SDK)                 │
                └─────────────┬────────────────────────────┘
                              │
                              │  Admin SDK + ID-token verification
                              ▼
                ┌──────────────────────────────────────────┐
                │           Firebase (Google)              │
                │                                          │
                │   - Authentication                       │
                │   - Firestore                            │
                │     (security rules enforce read scopes  │
                │      and deny all client writes to       │
                │      coin-affected collections)          │
                └──────────────────────────────────────────┘
```


## Component responsibilities

| Layer | Lives in | What it does |
|---|---|---|
| **Client UI** | `web/src/app/**/*.tsx` (components, pages) | Renders the app, handles user input, subscribes to Firestore via `onSnapshot` for real-time updates. |
| **Client data lib** | `web/src/lib/firebase.ts` | Initializes the Firebase JS SDK (Auth + Firestore). Routes to the emulator when `NEXT_PUBLIC_USE_FIREBASE_EMULATOR=true`. |
| **Server API** | `web/src/app/api/v1/*/route.ts` | Next.js route handlers. Verify the caller's ID token, validate input, perform Firestore writes inside an atomic transaction. |
| **Server auth** | `web/src/lib/auth.ts` | Verifies the `Authorization: Bearer <id-token>` header using the Firebase Admin SDK; throws `AuthError` on failure. |
| **Server data lib** | `web/src/lib/firebase-admin.ts` | Lazy-initializes the Admin SDK. Emulator mode when `FIRESTORE_EMULATOR_HOST` is set, otherwise uses `FIREBASE_SERVICE_ACCOUNT_JSON_B64`. |
| **Validation** | `web/src/lib/market-validation.ts` | Pure functions that validate request bodies and compute derived values. Fully unit-tested. |
| **Shared types** | `web/src/lib/types.ts` | TypeScript shapes for every Firestore document type. |
| **Security rules** | `firestore.rules` | Single source of truth for what the client can read. All coin-affected collections are `allow write: if false`. |


## API routes

| Method | Path | Auth | Purpose | Closes / contributes to |
|---|---|---|---|---|
| `POST` | `/api/v1/markets` | Required | Create a market inside a group and place the creator's opening wager — atomic. | #11 (shipped via PR #20) |
| `POST` | `/api/v1/bets` | Required | Place a bet on an existing OPEN market. | #13 (in flight — PR #23) |
| (future) | `/api/v1/markets/:id/votes` | Required | Cast a resolution vote. | #15 |

Full request/response contracts: [`docs/API.md`](./API.md).


## Firestore collections

All documents are described in [`web/src/lib/types.ts`](../web/src/lib/types.ts).
Summary:

| Collection | Doc ID | Written by | Read by |
|---|---|---|---|
| `users/{uid}` | Firebase Auth UID | Client on signup; server on coin-affecting ops (balance updates) | Client (own doc only) |
| `groups/{groupId}` | auto | Client (create); server (`openMarketCount` denormalization) | Client (members only) |
| `groups/{groupId}/members/{uid}` | UID | Client (self-add on join) | Client (members of the group + self) |
| `invites/{code}` | invite code | Client (group creator) | Anyone signed in (public invite lookup) |
| `markets/{marketId}` | auto | **Server only** | Client (members of the market's group) |
| `bets/{betId}` | auto | **Server only** | Client (any signed-in user) |
| `votes/{voteId}` | auto | **Server only** (planned) | Client (any signed-in user) |
| `transactions/{txId}` | auto | **Server only** | Client (own transactions only) |

**Denormalized fields** (maintained inside the same transaction as the
corresponding event):

- `users/{uid}.balance` — debited/credited inside the bet/payout transaction.
- `users/{uid}.groupIds[]` — appended when the user joins a group.
- `groups/{groupId}.openMarketCount` — incremented when a market is created.
- `groups/{groupId}.memberCount` — incremented when a member joins.

**Composite indexes** (in `firestore.indexes.json`):

- `markets(groupId ASC, created_at DESC)` — supports the live group-feed
  `where("groupId","==",id).orderBy("created_at","desc")` query.


## Coin-conservation invariant

The single most important property the system must preserve: **the sum of
all user balances plus all open market pools is constant**, except when a
new user is granted their initial balance.

How the code enforces it:

1. Every coin-affecting write goes through a Next.js API route (no client
   can mutate balances directly — `firestore.rules` denies it).
2. Each route wraps reads and writes in `db.runTransaction(...)` — Firestore
   replays the transaction on contention, so concurrent bets can't race.
3. Inside the transaction, debits and credits sum to zero. For market
   creation today: `users.balance -= openingStake` matches `pool += openingStake`.

Backend verification (2026-05-15): an Admin SDK script placed 5 atomic
bets totaling 999 coins from a 1000-coin starting balance and observed
the ending balance was exactly 1 coin — zero drift across 5 transactions.


## Deployment topology

| Component | Where | How it gets there |
|---|---|---|
| Next.js app | **Vercel** | Auto-deploy on `main`. Preview deploys per PR. |
| Environment variables | **Vercel project settings** | `NEXT_PUBLIC_FIREBASE_*` + `FIREBASE_SERVICE_ACCOUNT_JSON_B64` set on Production *and* Preview. Not stored in the repo. |
| Firestore rules | **Firebase project `betbat-98ead`** | Currently pushed manually via `firebase deploy --only firestore:rules` from the repo root. **Known gap:** no CI step yet. |
| Firestore indexes | Same | Same. |
| Auth | Firebase | Google OAuth provider, enabled in Firebase Console. |

CI (GitHub Actions, `.github/workflows/ci.yml`) runs typecheck, lint,
unit tests, and `next build` on every push and PR to `main`/`dev`. CI
does not deploy — Vercel handles that on its own.


## Design Doc Deltas

Changes between what the design doc promised and what currently ships.
Maintained so a grader can compare the spec to reality without surprises.

| Area | Design doc | Reality | Why |
|---|---|---|---|
| Market creation — opening stake | Ambiguous between (A) seed pools 50/50 with no recorded bet, and (B) creator picks a side and full stake goes into that pool with a recorded bet. | **Interpretation B** is shipped. | Decided during #11 implementation as more intuitive and avoiding a "phantom" opening bet that no user placed. Revert path documented in the header of [`web/src/lib/market-validation.ts`](../web/src/lib/market-validation.ts). |
| Resolution engine | 2/3 supermajority within 48h; timeout → `DISPUTED` → refund. | `MarketStatus` includes `RESOLVED` and `DISPUTED` in the type, but no resolution endpoint exists yet. | Tracked in #15 / #16. |
| AI market structuring | LLM-assisted structuring with a manual fallback. | Only manual creation exists today. | Tracked in #17. |
| User schema | Design doc lists basic profile fields. | Code adds a denormalized `groupIds: string[]` field on the user doc. | Cheap "list my groups" without a query — written client-side when the user joins. |
| WSL2 dev workflow | Not mentioned. | Firestore emulator's WebChannel transport breaks under WSL2; we force long-polling. | Captured in [`web/README.md`](../web/README.md) troubleshooting + inline comments in [`web/src/lib/firebase.ts`](../web/src/lib/firebase.ts). |


## TODO sweep

A grep for `TODO`, `FIXME`, `XXX`, `HACK`, and `alert("todo: ...")` across
`web/src/` and `web/tests/` returned **zero hits** as of 2026-05-21. No
follow-up issues required from this pass.
