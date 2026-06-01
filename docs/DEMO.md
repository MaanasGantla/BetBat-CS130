# BetBat — Demo Mode

How to run the app for a live demo, rehearsal, or seed-script run where you
need markets to resolve in seconds instead of hours.


## Time controls — `ALLOW_SHORT_DEADLINES`

The market-creation endpoint (`POST /api/v1/markets`) requires deadlines to be
at least **1 hour in the future** by default. This prevents users from spamming
short-lived markets in production.

For demos and seed scripts you can set:

```sh
ALLOW_SHORT_DEADLINES=true
```

When this env var is `"true"`, the validator skips the 1-hour minimum. Any
future-dated deadline is accepted (a deadline equal to or before "now" is
still rejected — that's a separate check).

### Local dev

Add to `web/.env.local`:

```
ALLOW_SHORT_DEADLINES=true
```

Then `npm run dev` as usual.

### Vercel preview / production

**Do not set this on production.** For a preview deploy used in a demo,
set the env var in Vercel → Project Settings → Environment Variables, scoped
to **Preview** only. After the demo, remove or set to `false`.


## Walking the demo

Once `ALLOW_SHORT_DEADLINES=true` is set:

1. Sign in
2. Create or join a group
3. New market → set deadline ~30 seconds in the future
4. Place bets from a couple of accounts (2-3 browsers / incognito windows)
5. Wait for the deadline to pass
6. Voting opens — cast votes from 2/3 of the group's members
7. RESOLVED state hits, payouts are written
8. Check user balances + transactions for the payout records


## Caveats

- The UI's "new market" form defaults to 7 days. To demo a short deadline,
  pick a custom date close to the current time using the datetime picker
- Voting only triggers once the deadline has passed. The cron-like endpoint
  `/api/v1/markets/:id/vote/trigger` is hit by the live group page when it
  detects an expired deadline (see [`groups/[id]/page.tsx`](../web/src/app/app/groups/[id]/page.tsx))
- Resolution payouts run inside the same transaction as the supermajority vote,
  so RESOLVED → balance update is instant
- If a 48-hour timeout fires without supermajority, the market goes to DISPUTED
  and all stakes refund. This timeout is in absolute hours; the
  `ALLOW_SHORT_DEADLINES` flag does not shorten it. To demo the dispute path,
  manually invoke `/api/v1/cron/resolve-disputed` after seeding a vote-stale
  market.
