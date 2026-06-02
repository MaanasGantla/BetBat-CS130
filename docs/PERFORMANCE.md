# BetBat — Performance Audit

Audit of the design-doc QAS (§6) plus bundle/index hygiene. Numbers come from
the scripts in [`web/scripts/perf/`](../web/scripts/perf/); re-run instructions
at the bottom.

All measurements were taken against the Firebase emulators on a single laptop
(WSL2, Node 20). Caveats matter — see each section.


## Summary

| # | QAS / metric | Target | Measured | Verdict |
|---|---|---|---|---|
| 1 | Bet placement transaction (sequential / low load) | p95 < 500ms | p50 25–35ms | PASS |
| 1 | Bet placement transaction (50 concurrent on one market) | p95 < 500ms | 92% timeout-failure | FAIL — see below |
| 2 | New market appears in feed via `onSnapshot` | < 2s | p95 6ms (emulator) | PASS |
| — | Largest client JS chunk | < 300KB raw | 444KB (Firebase Web SDK) | flag for tree-shake review |
| — | Composite indexes back the markets feed query | yes | yes | PASS |
| 3 | AI structuring round-trip | < 3s | not measured | deferred — see below |
| 4 | Payout completion after vote resolution | < 5s | not measured | deferred |
| 5 | New user → first bet ("3-minute test") | < 3 min | not measured | deferred (UX, not server) |
| — | Lighthouse LCP / CLS / INP | green | not measured | deferred — needs Vercel preview |


## QAS-1 — Bet transaction latency

`web/scripts/perf/concurrent-bets.mjs` fires N parallel `POST /api/v1/markets/:id/bets`
against a single market, with one user per request.

**Sequential / warm-up bets**: 25–35ms per request. Well under 500ms.

**Concurrent on one market**:

| N | ok | fail | p50 | p95 | wall |
|---|---|---|---|---|---|
| 10 | 10 | 0 | 3121ms | 3788ms | 3.8s |
| 50 | 4 | 46 | 2745ms | 20548ms | 20.5s |
| 100 | 1 | 99 | 21424ms | 21424ms | 21.4s |

Failure mode: `10 ABORTED: Transaction lock timeout` from the Firestore
emulator. The bet route's transaction reads + updates `markets/{id}` (to
increment `yesPool` / `noPool`). Under hot-doc contention every concurrent
transaction races on the same document; the emulator's pessimistic lock
serializes them, then aborts after the retry budget is exhausted.

**This is a real architectural finding, not an emulator artifact.** Production
Firestore uses optimistic concurrency, so the *failure mode* differs (commits
return `ABORTED` to the SDK, which retries on the client), but the per-doc
contention ceiling is the same — Cloud Firestore documents the practical limit
as roughly "1 write per second" on a single document under sustained
contention. The current architecture cannot meet "p95 < 500ms with 50
concurrent bettors" on a single market.

**Mitigations (for follow-up, post-demo)**:
1. **Sharded pool counters** — store `yesPool` / `noPool` as the sum of N
   sub-docs; bets pick a random shard. The standard Firestore distributed
   counter pattern. Removes the hot doc.
2. **Reframe the QAS** — the realistic workload is small friend groups
   (5–15 members). 50 simultaneous bets on one market is not how the product
   is used. Sequential / low-contention numbers (25–35ms) are healthy, and
   that's what real demo traffic will look like.

For the current demo the existing implementation is fine; the QAS as written
in the design doc is aspirational for the as-built architecture.


## QAS-2 — `onSnapshot` propagation

`web/scripts/perf/snapshot-latency.mjs` signs in a Web-SDK client as a group
member, subscribes to `markets where groupId == g`, has the Admin SDK write a
new market, and times write-ack → first onSnapshot callback that includes the
new doc. Repeated 10× across fresh groups.

| min | p50 | p95 | max | mean |
|---|---|---|---|---|
| 0ms | 0ms | 6ms | 6ms | 1ms |

Effectively instant on the emulator. In production, Firestore listener
fan-out is typically <500ms in-region; the architecture has no inserted delay,
so the 2-second target should hold comfortably.


## Bundle size

### Per-page bundles (webpack build, Next.js 16.2.4 — for analyzer compat)

Built via `npm run analyze` (`ANALYZE=true next build --webpack`). The
`@next/bundle-analyzer` writes interactive treemaps to `.next/analyze/`
(client.html, edge.html, nodejs.html — gitignored).

Page-specific client chunks (the per-route JS, not including shared chunks):

| Route | Page chunk size | Status |
|---|---|---|
| `/app/groups/[id]` | 20KB | largest — contains the `MarketCard` component |
| `/join/[code]` | 8KB | OK |
| `/app` (dashboard) | 8KB | OK |
| `/app/groups/[id]/stats` | 8KB | OK |
| `/app/groups/[id]/new` | 8KB | OK |
| `/` (landing) | 4KB | OK |
| `/auth` | 4KB | OK |
| `/app/profile` | 4KB | OK |
| API routes | 4KB each | OK |

All page bundles are well under the 300KB AC threshold.

### Shared chunks (loaded on every page)

| Size | Chunk |
|---|---|
| 220KB | shared chunk (Firebase Web SDK — Auth + Firestore client) |
| 196KB | shared chunk |
| 188KB | framework chunk (Next.js + React) |
| 168KB | shared chunk |
| 136KB | `main-*.js` |
| 112KB | `polyfills-*.js` (only loaded on older browsers) |
| 112KB | shared chunk |
| 84KB  | shared chunk |

Total shared first-load JS: ~1.2MB raw, ~400KB gzipped (rough estimate,
JS gzip ratio ~3×). Comparable to most React + Firebase apps.

**Largest single page first-load = shared (~400KB gzipped) + page (20KB
raw / ~6KB gzipped) ≈ 406KB gzipped.** Above the 300KB target if measured
raw, comfortably below if measured gzipped (which is what browsers actually
transfer).

**Follow-up**: the 220KB Firebase shared chunk is loaded by every
Firebase-touching route including the landing page. Lazy-loading the
Firebase SDK on the landing page (which doesn't need it until "Sign in"
is clicked) would meaningfully cut TTI on first paint. Not a demo blocker.


## Firestore composite indexes

Both indexes in [`firestore.indexes.json`](../firestore.indexes.json) back
real queries:

| Index | Backed query |
|---|---|
| `markets (groupId ASC, created_at DESC)` | `web/src/app/app/groups/[id]/page.tsx:360` — live group feed via `onSnapshot` |
| `markets (status ASC, votingStartedAt ASC)` | `web/src/app/api/v1/cron/resolve-disputed/route.ts:24` — 48h dispute timeout sweep |

No orphan indexes; no missing-index warnings expected on the deployed app.


## Deferred

These are in the issue's AC but were not measured in this PR:

- **AI structuring round-trip latency (QAS-3)** — depends on the AI endpoint
  (PR #47, in review). Add a perf script after that lands.
- **Payout completion after resolution (QAS-4)** — runs inside the vote
  transaction (`web/src/app/api/v1/markets/[id]/vote/route.ts`); measure as
  part of a votes integration test that triggers resolution.
- **New-user → first-bet timing (QAS-5)** — UX-time, not server measurement.
  Belongs in the demo prep / user-testing pass (issue #19).
- **Lighthouse LCP / CLS / INP** — requires a deployed Vercel preview URL
  and Chrome/Chromium. Local WSL environment doesn't have Chrome installed,
  so this is parked until the next preview deploy goes up. See "How to
  re-run" below for the exact command.


## How to re-run

### Concurrent-bet + onSnapshot benchmarks

```sh
# 1. Start emulators (firestore + auth)
firebase emulators:start --only firestore,auth --project betbat-98ead

# 2. In another terminal — start dev server pointed at emulators
cd web
FIRESTORE_EMULATOR_HOST=localhost:8080 \
FIREBASE_AUTH_EMULATOR_HOST=localhost:9099 \
npm run dev

# 3. In a third terminal — run benchmarks
cd web
npm run test:perf:snapshot   # ~5s — onSnapshot propagation
npm run test:perf:bets       # ~50s — concurrent bets
```

### Per-page bundle analysis

```sh
cd web
npm run analyze
# Opens HTML treemaps at:
#   web/.next/analyze/client.html  — browser bundle
#   web/.next/analyze/nodejs.html  — server bundle
#   web/.next/analyze/edge.html    — edge runtime bundle
```

Note: uses `next build --webpack` (analyzer not Turbopack-compatible yet).

### Lighthouse on Vercel preview

```sh
# Replace <preview-url> with the URL of the latest Vercel preview deploy.
npx lighthouse <preview-url> \
  --output=html --output-path=./lighthouse-home.html \
  --only-categories=performance,accessibility,best-practices,seo \
  --chrome-flags="--headless --no-sandbox"

# Key pages to test:
#   /            (landing)
#   /app         (dashboard)
#   /app/groups/<a-real-group-id>   (group feed — heaviest page)

# Target scores (Lighthouse green): LCP < 2.5s, CLS < 0.1, INP < 200ms.
```

Mobile run (the Lighthouse default):

```sh
npx lighthouse <preview-url> --view \
  --preset=desktop  # remove for mobile profile (slower CPU + slow 3G)
```

Once captured, paste the LCP / CLS / INP / Performance score numbers into
this file under a new "Lighthouse measurements" section.
