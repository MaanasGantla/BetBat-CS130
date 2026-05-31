# BetBat — web app

The Next.js app for BetBat, a social prediction market for friend groups.
This directory contains everything that runs in the browser plus the
Next.js API routes that perform server-side coin operations.

For the project overview and repo-wide layout, see the [top-level README](../README.md).


## Tech stack

- **Framework:** Next.js 16 (App Router) on React 19 + TypeScript
- **Styling:** Tailwind CSS 4
- **Auth:** Firebase Authentication (Google sign-in)
- **Database:** Firestore — accessed client-side (read-only by security rules)
  and server-side via the Firebase Admin SDK (all coin-touching writes)
- **Tests:** Vitest (unit) + a standalone integration script against the
  Firestore emulator (`tests/markets.integration.test.mjs`)
- **Deploys to:** Vercel


## Prerequisites

- Node.js 20.x or later (CI runs on Node 20 LTS)
- npm 10.x or later
- A Firebase project (the team uses `betbat-98ead` — get config from
  Imaan if you need access)
- Firebase CLI if you want to run the emulator locally:
  `npm install -g firebase-tools`


## First-time setup

```bash
git clone https://github.com/wimaan3/BetBat-CS130.git
cd BetBat-CS130/web
npm install
cp .env.example .env.local
# Then fill in .env.local with values from the Firebase Console
# (Project Settings → General → Your apps → SDK setup and configuration)
```

The required env vars are documented inline in [`.env.example`](./.env.example).
Short version:

- `NEXT_PUBLIC_FIREBASE_*` — six vars, copy from the Firebase Console.
- `NEXT_PUBLIC_USE_FIREBASE_EMULATOR=true` — recommended for dev so you
  don't touch prod data.
- `FIRESTORE_EMULATOR_HOST=localhost:8080` and
  `FIREBASE_AUTH_EMULATOR_HOST=localhost:9099` — needed by the Admin SDK
  when the API routes also run against the emulator.
- `FIREBASE_SERVICE_ACCOUNT_JSON_B64` — only required when running against
  real Firebase (i.e., production / preview deploys on Vercel).


## Running locally

### Option A — against the Firebase emulator (recommended)

In one terminal, from the **repo root**:

```bash
firebase emulators:start --only firestore,auth
```

This starts:
- Firestore emulator on `localhost:8080`
- Auth emulator on `localhost:9099`
- Emulator UI on `localhost:4000`

In a second terminal, from `web/`:

```bash
npm run dev
```

Open `http://localhost:3000`. The Auth UI in the emulator can mint test
users; sign in with one of them to exercise the app without touching
production Firestore.

### Option B — against real Firebase

Set `NEXT_PUBLIC_USE_FIREBASE_EMULATOR=false` (or remove it) in `.env.local`,
then `npm run dev`. Useful for visual testing when the emulator behaves
differently from prod (see WSL2 note below).


## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Start the Next.js dev server with hot reload. |
| `npm run build` | Production build. Validates types and prerenders static pages. |
| `npm start` | Serve the production build (run `build` first). |
| `npm run typecheck` | `tsc --noEmit` over the whole project. |
| `npm run lint` | ESLint via `next lint`. |
| `npm test` | Run all Vitest unit tests once. |
| `npm run test:watch` | Vitest in watch mode. |
| `npm run test:ui` | Vitest's web UI. |
| `npm run test:rules` | Firestore security-rules unit tests (requires emulator on `localhost:8080`). |


## Testing

**Unit tests** live next to the code they cover (e.g. `src/lib/market-validation.test.ts`)
and run under Vitest with `jsdom`. `npm test` runs all of them.

**Firestore rules tests** live at `tests/firestore-rules/rules.test.ts` and
load `firestore.rules` from the repo root, exercising every collection
against authenticated / unauthenticated / member / non-member contexts.
They need the Firestore emulator running:

```bash
# Terminal 1
firebase emulators:start --only firestore

# Terminal 2
npm run test:rules
```

They use a separate `vitest.rules.config.ts` so they're kept out of the
default `npm test` loop.

**Integration test** for the market creation API lives at
`tests/markets.integration.test.mjs`. It is intentionally a plain Node
script (not Vitest) so it can talk to the live Auth + Firestore emulators
end-to-end. To run it:

```bash
# Terminal 1 — start emulators
firebase emulators:start --only firestore,auth

# Terminal 2 — start the dev server with emulator routing
NEXT_PUBLIC_USE_FIREBASE_EMULATOR=true \
FIRESTORE_EMULATOR_HOST=localhost:8080 \
FIREBASE_AUTH_EMULATOR_HOST=localhost:9099 \
npm run dev

# Terminal 3 — run the test
node tests/markets.integration.test.mjs
```


## Project layout (inside `web/`)

```
src/
├── app/                  # Next.js App Router pages and API routes
│   ├── api/v1/markets/   # Market creation endpoint (POST)
│   ├── app/              # Authenticated area (groups, markets, profile)
│   ├── join/[code]/      # Public invite-code landing page
│   └── ...               # Sign-in, sign-up, marketing pages
├── lib/
│   ├── firebase.ts       # Client SDK init (auth + Firestore)
│   ├── firebase-admin.ts # Server-side Admin SDK (lazy-init, emulator-aware)
│   ├── auth.ts           # ID token verification helper for API routes
│   ├── market-validation.ts
│   └── types.ts          # Shared domain types
└── tests/                # Integration tests (Node, not Vitest)
```


## Deployment

- **Vercel** auto-deploys `main` and creates preview deploys for every PR.
  Environment variables are configured in the Vercel project settings, not
  in the repo. The `NEXT_PUBLIC_*` vars and `FIREBASE_SERVICE_ACCOUNT_JSON_B64`
  must be set for Production *and* Preview.
- **Firestore rules and indexes** are *not* deployed automatically by CI or
  Vercel. After changing `firestore.rules` or `firestore.indexes.json` (in
  the repo root), someone with Firebase access must push them. From `web/`:
  ```bash
  npm run deploy:rules      # rules only
  npm run deploy:indexes    # indexes only
  npm run deploy:firebase   # both
  ```
  These wrap `firebase deploy --only ...` and target whichever project is
  selected in `.firebaserc` (currently `betbat-98ead`). Requires
  `firebase-tools` installed globally (`npm install -g firebase-tools`).
  **These commands deploy to the live Firebase project** — there is no
  staging Firestore project, so a misconfigured rules push affects
  production immediately. Review `firestore.rules` carefully before running.


## Troubleshooting

**WSL2 + Firestore emulator: `Failed to fetch` / CORS errors in the
browser.** The Firestore Web SDK's default WebChannel streaming transport
breaks under WSL2's loopback. We force long-polling in `src/lib/firebase.ts`
when the emulator flag is on, which avoids the issue. If you still see it,
double-check that `NEXT_PUBLIC_USE_FIREBASE_EMULATOR=true` and that the
emulator is binding to `0.0.0.0` (it does by default per `firebase.json`).

**`auth/invalid-api-key` during `next build`.** Firebase Auth rejects empty
API keys at module load, and Next.js prerenders the not-found page during
build. The CI workflow passes non-empty placeholder values for this reason.
If you hit this locally, make sure `NEXT_PUBLIC_FIREBASE_API_KEY` is set
in your shell or `.env.local`.

**"Firebase Admin SDK not configured" from an API route.** Either set
`FIREBASE_SERVICE_ACCOUNT_JSON_B64` (real Firebase) or
`FIRESTORE_EMULATOR_HOST` + `FIREBASE_AUTH_EMULATOR_HOST` (emulator). The
Admin SDK auto-detects which mode it's in.


## Contributing

Follow the PR template at
[.github/pull_request_template.md](../.github/pull_request_template.md).
Short version: branch off `dev`, open PRs into `dev`, get one teammate to
review, squash-merge. `dev → main` rollups happen periodically.
