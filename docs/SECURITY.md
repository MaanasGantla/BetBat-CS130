# BetBat — Security

One-page summary of the security posture: controls in place, threats they address, and how to verify each.

For the system architecture see [`docs/ARCHITECTURE.md`](./ARCHITECTURE.md); for endpoint contracts see [`docs/API.md`](./API.md).

## Threat model — what we worry about

- **Coin manipulation:** a client tries to grant itself coins, double-spend, or take payouts it didn't earn.
- **Cross-group access:** a signed-in user tries to read or write data in groups they aren't a member of.
- **Unauthenticated access:** anyone (no Firebase ID token) tries to read or write app data.
- **Dependency vulnerabilities:** known CVEs in npm packages reach production.
- **Operational risk:** Firestore rules drift between repo and live project; service-account secrets leak.

Out of scope for this iteration: CSRF, clickjacking, rate-limit-driven DoS, prompt injection on the AI endpoint (tracked separately in #25 follow-ups), and Firebase App Check (planned, see "Roadmap" below).

## Code-level controls

| Control | Threat addressed | Evidence |
|---|---|---|
| Every `/api/v1/*` route verifies the Firebase ID token via Admin SDK; rejects with 401 if missing or invalid | Unauthenticated access | `web/src/lib/auth.ts` (`requireAuth`); used by `markets/route.ts`, `markets/[id]/bets/route.ts`, `markets/[id]/vote/route.ts`, `markets/[id]/vote/trigger/route.ts`, `bets/structure/route.ts`, `groups/[id]/stats/route.ts` |
| Group-membership check before any coin-affecting write (reads `groups/{gid}/members/{uid}`; returns 403 if missing) | Cross-group access via the API | `web/src/app/api/v1/markets/route.ts` (lines 77-94), `markets/[id]/bets/route.ts`, `markets/[id]/vote/route.ts` |
| All coin operations run inside a single Firestore transaction (read user balance + write balance + pool + bet/vote/transaction docs atomically) | Double-spend, partial writes, race conditions on concurrent bets | `markets/route.ts`, `markets/[id]/bets/route.ts`, `markets/[id]/vote/route.ts`. Verified end-to-end by `web/tests/markets.integration.test.mjs` (10 parallel bets, coin-conservation invariant holds) |
| `markets`, `bets`, `votes`, `transactions` collections deny all client writes at the Firestore rule level — only Admin SDK (via API routes) can mutate them | Client bypass of server validation | `firestore.rules` (`allow write: if false`). Covered by `web/tests/firestore-rules/rules.test.ts` |
| `users/{uid}` create rule pins `balance == 1000` and limits the field allowlist; update rule blocks changes to `balance` and `created_at` | Self-granting coins, smuggling extra fields (e.g. `admin: true`) | `firestore.rules` (users/{userId} match block). Covered by `rules.test.ts` |
| `transactions/{txId}` read rule restricts to the owning user | Cross-user transaction history leak | `firestore.rules` + `rules.test.ts` |
| Server-side input validation on every endpoint (pure functions with unit tests) | Bad client input causing inconsistent state or crashes | `market-validation.ts` + `.test.ts` (59 cases), `bet-validation.ts` + `.test.ts` (13 cases) |
| Firebase config keys loaded from env vars only — never committed | Secret leakage via the repo | `firebase.ts` reads `process.env.NEXT_PUBLIC_FIREBASE_*`; `.env.local` is gitignored; `.env.example` placeholders only |
| Lazy server-side Admin SDK init; fails loud if `FIREBASE_SERVICE_ACCOUNT_JSON_B64` is missing | Misconfigured prod deploy silently using default credentials | `firebase-admin.ts` (throws `Error("Firebase Admin SDK not configured...")`) |

## Dependency posture

`npm audit` on `web/` triaged 2026-05-31:

| Vulnerability | Severity | Decision | Rationale |
|---|---|---|---|
| `brace-expansion 5.0.2 - 5.0.5` | Moderate | Resolved | Fixed by `npm audit fix` |
| `protobufjs <=7.5.7` | Moderate | Resolved | Fixed by `npm audit fix` |
| `next` (high) | High | Accepted | Fix requires `npm audit fix --force` (major version bump). Defer until after W10 demo to avoid late-breaking changes; revisit in next iteration |
| `postcss <8.5.10` | Moderate | Accepted | Transitive via TailwindCSS; `--force` upgrade risks build pipeline. Defer to post-demo cleanup |
| `uuid <11.1.1` | Moderate | Accepted | Transitive via `firebase-admin` → `@google-cloud/firestore`. Cleared when Google upgrades upstream; no direct path |
| `retry-request`, `teeny-request`, `@google-cloud/*` (transitive) | Moderate | Accepted | All transitive via `firebase-admin`. No direct fix path until upstream releases |

Status after the round of safe upgrades: **10 vulnerabilities (9 moderate, 1 high)**, all accepted with documented rationale above.

**Dependabot:** alerts enabled (GitHub default for public repos; this repo is private but the alerts panel is active). Weekly version updates configured in `.github/dependabot.yml`, targeting `dev`.

## Firebase Console hygiene

These items live in the [Firebase Console](https://console.firebase.google.com/project/betbat-98ead) — not in the repo. Each is a one-time configuration step; verify on the live project after merging.

| Item | Status | Where |
|---|---|---|
| Authentication: only Google sign-in provider enabled (no Email/Password, Anonymous, etc.) | Confirm in Console | Authentication → Sign-in method |
| Authorized domains include the production Vercel domain (and a documented pattern for preview deploys) | Confirm in Console | Authentication → Settings → Authorized domains |
| Firestore rules deployed and match `firestore.rules` in this repo | Run `npm run deploy:rules` from `web/` after any rule change | Firestore → Rules |
| Firestore composite indexes deployed and match `firestore.indexes.json` | Run `npm run deploy:indexes` after any index change | Firestore → Indexes |
| Budget alert at $5/month (Blaze plan only) | Configure in Console | Project Settings → Usage and billing → Budgets |
| Daily backup schedule (Blaze plan) OR documented manual export runbook | Configure in Console | Firestore → Backups |

## Vercel deploy hygiene

| Item | Status | Where |
|---|---|---|
| At least two team members have admin access to the Vercel project | Bus-factor mitigation — confirm | Vercel project settings → Members |
| All `NEXT_PUBLIC_FIREBASE_*` env vars set for Production AND Preview environments | Confirm in Vercel UI | Vercel project → Settings → Environment Variables |
| `FIREBASE_SERVICE_ACCOUNT_JSON_B64` set for Production AND Preview | Confirm | same |

### Rollback runbook

If a deploy breaks production:

1. Open the Vercel project → Deployments tab
2. Find the last known-good deployment (green check, dated before the bad one)
3. Click the three-dot menu → **Promote to Production**
4. Verify the production URL serves the rolled-back build

For Firestore-rules-related breakage:

1. Check out the last known-good `firestore.rules` from git: `git log --oneline -- firestore.rules`, then `git show <sha>:firestore.rules > firestore.rules`
2. Run `npm run deploy:rules` from `web/`
3. Re-test the affected flow

### Secret rotation

If `FIREBASE_SERVICE_ACCOUNT_JSON_B64` is suspected to have leaked:

1. [Firebase Console](https://console.firebase.google.com/project/betbat-98ead) → Project Settings → Service accounts
2. Generate a new private key (downloads JSON)
3. Base64-encode: `cat key.json | base64 -w 0`
4. Paste the new value into Vercel for both Production and Preview environments
5. Redeploy from Vercel UI (or push an empty commit to `main`)
6. After confirming the new key works, revoke the old key from the same Service Accounts page

## Verification

| Surface | How to verify |
|---|---|
| Firestore rules behavior | `firebase emulators:start --only firestore` then `cd web && npm run test:rules` (35 tests covering all 7 collections) |
| Atomic coin transactions | `cd web && node tests/markets.integration.test.mjs` (against the Firestore + Auth emulators; verifies the coin-conservation invariant under 10 parallel bets) |
| Input validation logic | `cd web && npm test` (`market-validation.test.ts`, `bet-validation.test.ts`) |
| End-to-end auth flow | `cd web && npm run dev`, sign in via Google, place a bet, confirm balance update, sign out, attempt to read another user's transaction → expected to fail at the rule layer |

## Roadmap (out of scope for this iteration; tracked for follow-up)

- **Firebase App Check** — limits the public web API key to first-party traffic. Requires a client-side SDK addition and a debug-token plan for local dev. Deferred until after the W10 demo
- **Rate limiting on `/api/v1/bets/structure`** — design doc specifies 10/user/day. Storage (counter on user doc) + transaction-safe increment under #17 scope
- **Per-user rate limiting on `/api/v1/markets`** — sane create limit (e.g., 20/day) to prevent spam
- **CI `npm audit` gate** — fail PRs that introduce new HIGH+ vulnerabilities. Defer until the current accepted list is cleared
- **CodeQL scanning** — free for public repos; requires repo to be public (currently private)
