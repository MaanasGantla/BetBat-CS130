// Shared E2E fixtures.
//
// Provides:
//   • mintIdToken(uid) — mints a Firebase ID token for an arbitrary uid
//     via the Auth emulator's REST endpoint. Used for authenticated API
//     requests in tests.
//   • API_BASE — base URL for API requests
//   • seed user IDs that match web/scripts/seed-demo.mjs

export const AUTH_HOST = process.env.FIREBASE_AUTH_EMULATOR_HOST ?? "localhost:9099";
export const PROJECT_ID = "betbat-98ead";
export const API_BASE =
  (process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:3000") + "/api/v1";

export const SEED_USERS = {
  alex: "demo-alex",
  jordan: "demo-jordan",
  riley: "demo-riley",
};

export const SEED_GROUP_ID = "demo-group-friends";
export const SEED_INVITE_CODE = "FRIENDS1";

export const SEED_MARKETS = {
  openSoon: "demo-market-soon",
  openWeek: "demo-market-week",
  voting: "demo-market-voting",
  resolved: "demo-market-resolved",
  disputed: "demo-market-disputed",
};

// Mint an ID token via the Auth emulator's custom-token exchange flow.
// Requires the Admin SDK to have created a user with this uid first
// (the seed script does this).
export async function mintIdToken(uid: string): Promise<string> {
  // Step 1: ask the Admin SDK (running in-process) to create a custom token.
  // We can't use Admin SDK in the test file directly without bringing in
  // firebase-admin as a test-time dep, so we use the Auth emulator's
  // built-in REST endpoint that mints custom tokens for ANY uid in dev mode.
  const customTokenRes = await fetch(
    `http://${AUTH_HOST}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake-api-key`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ localId: uid, returnSecureToken: true }),
    },
  );

  if (customTokenRes.ok) {
    const json = (await customTokenRes.json()) as { idToken: string };
    return json.idToken;
  }

  // Fallback: try signInWithPassword (if user already exists with a default password)
  // The Auth emulator accepts signInWithCustomToken with a synthesized custom token
  // for any uid, but only via Admin SDK. The simplest reliable path is signUp+returnSecureToken.

  // If signUp failed because the user exists, the seed script already minted
  // them — sign in with the emulator's "lookup by localId" REST endpoint.
  // The emulator doesn't expose a direct uid → idToken endpoint, but a
  // workaround is signInWithCustomToken using a Firebase-issued custom token.

  // For test purposes, the cleanest path is the integration-test pattern:
  // use the Admin SDK to mint a custom token + exchange. We'll do that here.
  const adminToken = await mintViaAdminSDK(uid);
  return adminToken;
}

// Mints an ID token by calling the Admin SDK in a child process — keeps the
// firebase-admin dep out of the e2e test file imports.
async function mintViaAdminSDK(uid: string): Promise<string> {
  const { initializeApp, getApps, deleteApp } = await import(
    "firebase-admin/app"
  );
  const { getAuth } = await import("firebase-admin/auth");

  process.env.FIRESTORE_EMULATOR_HOST =
    process.env.FIRESTORE_EMULATOR_HOST ?? "localhost:8080";
  process.env.FIREBASE_AUTH_EMULATOR_HOST =
    process.env.FIREBASE_AUTH_EMULATOR_HOST ?? AUTH_HOST;

  const existing = getApps().find((a) => a.name === "e2e-token-mint");
  const app = existing ?? initializeApp({ projectId: PROJECT_ID }, "e2e-token-mint");
  const auth = getAuth(app);

  const customToken = await auth.createCustomToken(uid);
  const exchangeRes = await fetch(
    `http://${AUTH_HOST}/identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=fake-api-key`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: customToken, returnSecureToken: true }),
    },
  );
  if (!exchangeRes.ok) {
    throw new Error(
      `token exchange failed: ${exchangeRes.status} ${await exchangeRes.text()}`,
    );
  }
  const { idToken } = (await exchangeRes.json()) as { idToken: string };

  if (!existing) await deleteApp(app);
  return idToken;
}
