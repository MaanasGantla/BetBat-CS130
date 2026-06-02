# BetBat — Security Audit & Controls

This document lists each security control implemented, the threat it
addresses, and where the evidence lives. Required by Issue #25 AC.

Audit method: 4 parallel read-only review agents on 2026-05-31 plus an
adversarial-verification workflow against actual source code. Full findings
in the local notes dir (`AUDIT_2026-05-31.md`) and across PRs #48, #51,
#55, #58, #59, #60, #64, #65, #66, #67.


## Threat model

BetBat is a closed social prediction market app. The realistic attack
surface, in priority order:

1. **Coin manipulation** — a user mints, double-spends, or otherwise
   creates coins, breaking the parimutuel invariant.
2. **Cross-group access** — a user reads or writes data in a group they
   don't belong to.
3. **Vulnerable dependencies** — a known CVE in an npm dep enables RCE,
   prototype pollution, or DoS.
4. **Endpoint abuse** — a user spams market creation, AI structuring,
   or other write endpoints.
5. **Public destructive endpoints** — a cron endpoint or admin path is
   reachable without auth.
6. **Secret exposure** — keys committed to the repo or leaked through
   error responses.

OWASP Top 10 categories that apply: A01 Broken Access Control, A02
Cryptographic Failures (secret handling), A04 Insecure Design, A05
Security Misconfiguration, A06 Vulnerable Components, A07 Identification
and Authentication Failures. SQL injection (A03) and SSRF (A10) don't
apply — no SQL, no server-side outbound HTTP from user input.


## Controls

### Authentication

| Control | Threat | Where |
|---|---|---|
| Every `/api/v1/*` route verifies the Firebase ID token via Admin SDK before any business logic. Unauthenticated requests get HTTP 401. | A07 — anon writes | `web/src/lib/auth.ts` (`requireAuth()`), called from every route's first line |
| ID tokens are short-lived (Firebase default ~1h) and refreshed on the client; routes never accept long-lived API keys. | A07 | Firebase Auth platform |
| Google OAuth is the only enabled provider; Email/Password and Anonymous are intentionally disabled to keep the identity provider single-sourced. | A07 | Firebase Console (`FIREBASE_QUICK_WINS.md` §4) |

### Authorization

| Control | Threat | Where |
|---|---|---|
| Every mutating route checks group membership inside the same transaction that does the write (read `groups/{groupId}/members/{uid}`; throw 403 if missing). | A01 cross-group writes | `markets/route.ts`, `markets/[id]/bets/route.ts` (re-added in PR #64 after the 2026-05-31 regression), `markets/[id]/vote/route.ts`, `markets/[id]/vote/trigger/route.ts` |
| Firestore rules deny ALL client writes to `markets`, `bets`, `votes`, `transactions`. Every coin operation goes through an API route running Admin SDK. | A01 client tampering | `firestore.rules` lines 47-69 |
| Firestore rules restrict reads of `bets` and `votes` to group members (cross-doc lookup via `get(/markets/{marketId}).data.groupId`). | A01 cross-group reads | `firestore.rules` lines 53-69 (PR #67) |
| `users/{uid}` create requires `balance == 1000` exactly and `keys().hasOnly(...)` whitelisting allowed fields. Closes the "client signs up with custom initial balance" gap from PR #8. | A04 mint-on-signup | `firestore.rules` lines 17-22 (PR #48) |
| `users/{uid}` update forbids changing `balance` or `created_at` from the client. | A01 self-mint | `firestore.rules` line 21 |
| `transactions/{txId}` is readable only by the owning user. | A01 stat leak | `firestore.rules` line 67 |

### Input validation

| Control | Threat | Where |
|---|---|---|
| Pure validators for every mutating route. Type checks, range checks, max-length checks (280 chars for text fields, 100,000 cap on opening stake, integer-only stakes). Same patterns for bets and votes. | A04 malformed input | `web/src/lib/{market,bet,vote}-validation.ts` with 132+ unit tests across 5 test files |
| JSON parse errors return 400 rather than 500. | A05 error-handling leak | every route's try/catch around `req.json()` |
| Pure-function validators are fully unit-tested before being wired into the route — validation logic is testable without Firestore. | quality | `npm test` |

### Atomicity / integrity

| Control | Threat | Where |
|---|---|---|
| All coin operations run inside Firestore transactions: balance debit, pool increment, Bet doc write, Transaction doc write — atomic or none. | coin race / partial state | `markets/route.ts`, `markets/[id]/bets/route.ts`, `markets/[id]/vote/route.ts`, `cron/resolve-disputed/route.ts` |
| Bet placement uses `FieldValue.increment(-amount)` rather than read-then-write. Concurrent bets correctly serialize on the user doc. | TOCTOU on balance | `markets/[id]/bets/route.ts` |
| `Math.floor` on parimutuel payouts prevents fractional-coin creation across rounding. Empty winning pool routes to DISPUTED + refund rather than a divide-by-zero. | coin mint via rounding | `web/src/lib/resolution.ts:calculatePayout` + vote route guard |

### Rate limiting

| Control | Threat | Where |
|---|---|---|
| Per-user daily cap of 20 market creations, atomically tracked on the user doc inside the same transaction. Returns 429 when exceeded. Resets at UTC midnight. | endpoint abuse | `web/src/lib/rate-limit.ts` + `markets/route.ts` (PR #65); 10 unit tests on the pure decision logic |
| Pure rate-limit decision is reusable for any future endpoint that needs a per-day cap (e.g., `/api/v1/bets/structure` 10/day once Arnav's PR #47 lands). | future endpoint abuse | `web/src/lib/rate-limit.ts` |
| Cron endpoint requires `Bearer ${CRON_SECRET}` and **fails closed** in non-emulator environments when the secret is unset — the previous fail-open behavior is fixed. | A05 misconfig | `web/src/app/api/v1/cron/resolve-disputed/route.ts` (PR #64) |

### Dependency posture

| Control | Threat | Where |
|---|---|---|
| `npm audit --omit=dev` reports zero vulnerabilities. Went from 17 (7 high) → 0 in PR #55 via targeted upgrades + `overrides` block for uuid and postcss. | A06 | `web/package.json` |
| CI runs `npm audit --audit-level=high --omit=dev` on every push and PR (currently non-blocking, surfaces new CVEs in the PR output). | future regressions | `.github/workflows/ci.yml` (PR #55) |
| Dependabot enabled for security updates and weekly version updates targeting `dev`, max 5 open PRs, `tech-debt` label. | future regressions | `.github/dependabot.yml` (PR #55) |
| GitHub Dependabot **alerts** enabled in Settings → Security. | discovery | repo settings (verified 2026-05-31) |

### Secret handling

| Control | Threat | Where |
|---|---|---|
| Zero hardcoded secrets in source. Verified via `grep -rE "API_KEY=\|SECRET=\|PASSWORD=\|Bearer ey" web/src/` — no matches. | A02 | repo |
| All Firebase config loaded from `NEXT_PUBLIC_FIREBASE_*` env vars at module load. `lib/firebase.ts` throws at load time with a clear list of missing vars rather than crashing later with `auth/invalid-api-key`. | A05 misconfig | `web/src/lib/firebase.ts` (PR #65) |
| Server-side Admin SDK credentials loaded from `FIREBASE_SERVICE_ACCOUNT_JSON_B64` env var only; never logged. | A02 | `web/src/lib/firebase-admin.ts` |
| `.env.local` and `.env*` are gitignored. `.env.example` documents required env vars with placeholder values safe to commit. | A02 | `.gitignore`, `web/.env.example` |

### Response safety

| Control | Threat | Where |
|---|---|---|
| Catch blocks log via `console.error` (Vercel platform logs) but return `{ error: "Internal server error" }` to the client. No stack traces, no internal state. | A05 info leak | every route's catch block |
| Validation errors return field-level details only; never echo the raw request body. | A05 reflection | `validateMarketCreate`, `validateBetCreate`, `validateVote` |

### Defense-in-depth response headers

| Header | Value | Threat |
|---|---|---|
| `X-Frame-Options` | `DENY` | clickjacking |
| `X-Content-Type-Options` | `nosniff` | MIME confusion |
| `Referrer-Policy` | `strict-origin-when-cross-origin` | referrer leakage |
| `Permissions-Policy` | `camera=(), microphone=(), geolocation=()` | reduces capability surface |
| `Cross-Origin-Opener-Policy` | `same-origin-allow-popups` | required by Firebase Auth popup; documented in next.config.ts comment |

Set in `web/next.config.ts` (PR #58). CSP intentionally deferred — Firebase
Auth + Google sign-in popup tuning is risky pre-demo.

### Firestore rules unit tests

35 tests on the rules file using `@firebase/rules-unit-testing` against the
Firestore emulator (PR #51). Coverage across all 7 collections (users,
groups, members subcoll, invites, markets, bets, votes, transactions).
Asserts both succeed and fail cases for: signed-in vs anonymous, owner
vs other user, member vs non-member, write-protected fields.

CI runs the rules tests against a real Firestore emulator in a parallel
job — `firebase emulators:exec --only firestore "npm run test:rules"`
(PR #60).

### Audit-discovered regressions fixed today (2026-05-31)

| Finding | Fix | PR |
|---|---|---|
| Bets route lost its group-membership check during the 2026-05-31 dev rollup merge — any auth'd user could bet on any market | Restored the check (same pattern as vote route); added integration test for non-member 403 | #64 |
| Cron `resolve-disputed` failed open if `CRON_SECRET` env var was unset on Vercel | Now fails closed in non-emulator environments | #64 |
| Two divergent `calculatePayout` implementations; vote route used the untested one. Runtime impact mitigated by an upstream `if (winningPool === 0)` guard | Deleted the duplicate; vote route imports from `lib/resolution.ts` (the tested copy) | #66 |
| Vote route used inline supermajority math instead of the tested `lib/resolution.ts` helpers | Replaced with `supermajorityThreshold()` import | #66 |
| `AuthContext` omitted `groupIds: []` on user creation; the `User` type declares it required | Added the field; matches the hasOnly() whitelist | #66 |


## Operational hygiene (Imaan executes, Vercel + Firebase Console)

- **Authorized domains** in Firebase Auth match the production Vercel domain
- **Daily Firestore backups** enabled (Blaze plan) OR manual-export runbook documented (Spark plan)
- **$5/month budget alert** on Firestore (paid plans only)
- **Separate service account** for Vercel deploy environment, base64-encoded as `FIREBASE_SERVICE_ACCOUNT_JSON_B64`, rotated when team members join/leave
- **≥2 Vercel admins** for bus-factor mitigation
- **Vercel env-var audit**: all `NEXT_PUBLIC_FIREBASE_*` and `FIREBASE_SERVICE_ACCOUNT_JSON_B64` and `CRON_SECRET` set for both Production and Preview
- **Rollback runbook**: see `RUNBOOKS.md` (future) — for now, `vercel rollback` against the last green deploy
- **CI deploy gate** wires GitHub Actions status into Vercel's Git Integration so a failing CI run blocks the corresponding deploy (PR G — pending)


## Explicitly deferred (decisions, not gaps)

| Item | Rationale |
|---|---|
| **App Check** — would limit abuse of the public web API key by non-app clients | Breaks local dev without a debug-token plan. Deferred to post-demo; will roll out behind a feature flag. |
| **Content Security Policy header** | Firebase Auth popup + Google sign-in requires careful directive tuning. Risk-vs-benefit not justified pre-demo. |
| **Rate limit on `/api/v1/bets/structure`** (AI structuring, 10/day) | Endpoint not yet on `main` (Arnav's PR #47 in flight). The generic rate-limit helper from PR #65 is ready to wire in. |
| **Argon2id / bcrypt for password hashing** | Not applicable — Firebase Auth handles password storage; we don't manage credentials. |
| **WAF / DDoS protection** | Out of scope for a class project. Vercel and Cloud Firestore both have platform-level DDoS protection. |
| **SQL injection prevention** | Not applicable — no SQL anywhere; Firestore client SDKs are parameterized by design. |


## Quick verification commands

```sh
# 1. Zero npm vulns
cd web && npm audit --omit=dev

# 2. No hardcoded secrets in src
grep -rE "API_KEY=|SECRET=|PASSWORD=|Bearer ey" web/src/ && echo "FOUND" || echo "clean"

# 3. Run all unit tests (auth/validation/payout/rate-limit/etc.)
cd web && npm test -- --run

# 4. Run Firestore rules tests against emulator
firebase emulators:exec --only firestore "cd web && npm run test:rules"

# 5. Run vote + resolution integration test against emulator
firebase emulators:exec --only firestore,auth "cd web && npm run dev" &
node web/tests/vote.integration.test.mjs
```
