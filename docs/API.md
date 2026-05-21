# BetBat — API reference

Server-side endpoints exposed under `/api/v1/*`. All endpoints run inside
Next.js route handlers backed by the Firebase Admin SDK.

For the higher-level system view see [`docs/ARCHITECTURE.md`](./ARCHITECTURE.md).


## Conventions

**Authentication.** Endpoints marked **"Required"** expect a Firebase ID
token in the `Authorization` header:

```
Authorization: Bearer <firebase-id-token>
```

The client obtains the token from `auth.currentUser.getIdToken()` and the
server verifies it via `lib/auth.ts` → Firebase Admin Auth.

**Content type.** Request and response bodies are JSON.
Send `Content-Type: application/json`.

**Errors.** On failure, the response body is `{ "error": "<message>" }`
(plus an optional `details` field for validation errors). Status codes
follow standard HTTP conventions — see each endpoint's error table.

**Atomicity.** Endpoints that touch coin balances (create market, place
bet, payout, refund) execute all reads and writes inside a single
`db.runTransaction(...)` block. Firestore replays the transaction on
contention, so concurrent requests cannot double-spend.


---

## `POST /api/v1/markets`

Create a market inside a group, debit the creator's opening stake, and
record the creator's opening bet. All four writes (`markets`, `bets`,
`transactions`, plus the `users.balance` decrement) happen inside one
Firestore transaction.

**Auth:** Required.

**Implements:** Design doc §3 — "Pre: user is group member, body has
valid structure. Post: Firestore doc created with `status=OPEN`. Error:
403 if not member."

### Request body

```jsonc
{
  "groupId": "string — Firestore group ID",
  "question": "string — 1..200 chars, the question being predicted",
  "winCondition": "string — what makes YES resolve",
  "loseCondition": "string — what makes NO resolve",
  "openingStake": 50,                            // integer coins, > 0
  "creatorOutcome": true,                        // true = YES, false = NO
  "deadlineDate": "2026-06-01T18:00:00.000Z"     // ISO 8601, must be in the future
}
```

### Success response — `201 Created`

```json
{ "id": "auto-generated-market-id" }
```

The full market document is **not** returned — clients pick it up via
the same `onSnapshot` subscription that drives the live group feed.

### Error responses

| Status | When | Body |
|---|---|---|
| `400 Bad Request` | Body is not valid JSON. | `{ "error": "Body must be valid JSON" }` |
| `400 Bad Request` | Field-level validation failed (missing field, wrong type, deadline in the past, etc.). | `{ "error": "Validation failed", "details": [...] }` |
| `400 Bad Request` | User's balance is less than `openingStake`. | `{ "error": "Insufficient balance for opening stake" }` |
| `401 Unauthorized` | Missing or invalid ID token. | `{ "error": "<auth-error-message>" }` |
| `403 Forbidden` | User is not a member of `groupId`. | `{ "error": "User is not a member of this group" }` |
| `404 Not Found` | `groupId` does not exist, or the user's own profile doc is missing. | `{ "error": "Group not found" }` or `{ "error": "User profile not found" }` |
| `500 Internal Server Error` | Unhandled exception. The server logs the error; the client never sees internals. | `{ "error": "Internal server error" }` |

### Side effects (all inside the same transaction)

1. New doc in `markets/{auto}` with `status: "OPEN"`.
2. New doc in `bets/{auto}` recording the creator's wager on the chosen side.
3. New doc in `transactions/{auto}` with `type: "BET"`.
4. `users/{uid}.balance` decremented by `openingStake`.
5. `groups/{groupId}.openMarketCount` incremented by 1.

If any precondition fails (group missing, user not a member, insufficient
balance), **none** of the above writes happen.


---

## `POST /api/v1/bets` *(in flight — PR #23, Issue #13)*

Place a bet on an existing OPEN market. Documented here as the contract
PR #23 is targeting; update this section once that PR lands.

**Auth:** Required.

**Planned request body**

```jsonc
{
  "marketId": "string",
  "outcome": true,        // true = YES, false = NO
  "amount": 25            // integer coins, > 0, <= user's balance
}
```

**Planned success response — `201 Created`**

```json
{ "id": "auto-generated-bet-id" }
```

**Planned error cases**

| Status | When |
|---|---|
| `400` | Validation failure (bad body, non-positive amount, etc.). |
| `400` | Insufficient balance. |
| `401` | Missing or invalid ID token. |
| `403` | User is not a member of the market's group. |
| `404` | Market does not exist. |
| `409` | Market is not in `OPEN` status (already closed, voting, resolved, or disputed). |
| `500` | Unhandled exception. |

**Planned side effects (one transaction)**

1. New doc in `bets/{auto}`.
2. New doc in `transactions/{auto}` with `type: "BET"`.
3. `users/{uid}.balance -= amount`.
4. The market's `yesPool` or `noPool` (whichever side was bet on) `+= amount`.


---

## Future endpoints (tracked in open issues)

| Method | Path | Issue | Purpose |
|---|---|---|---|
| `POST` | `/api/v1/markets/:id/votes` | #15 | Cast a resolution vote. Trigger resolution + payout when the 2/3 supermajority threshold is hit, or auto-DISPUTE + refund on 48h timeout. |
| `POST` | `/api/v1/markets/:id/structure` | #17 | Pass a free-form question through an LLM to extract `question`, `winCondition`, `loseCondition`. Manual fallback already exists in the create-market form. |

This document will grow as those endpoints land. The integration test
pattern in `web/tests/markets.integration.test.mjs` is the template to
follow for each new route (real Firestore + Auth emulators, no mocks).
