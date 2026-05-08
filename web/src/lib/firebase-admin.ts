import { getApps, initializeApp, cert, type App } from "firebase-admin/app";
import { getAuth, type Auth } from "firebase-admin/auth";
import { getFirestore, type Firestore } from "firebase-admin/firestore";

// Server-side Firebase Admin SDK. Bypasses Firestore security rules — only used
// inside API routes after the user's identity has been verified by lib/auth.ts.
//
// Two configuration modes:
//
//   1) Emulator (local dev): set FIRESTORE_EMULATOR_HOST and
//      FIREBASE_AUTH_EMULATOR_HOST in .env.local. No credentials required.
//      Run `firebase emulators:start --only firestore,auth` in another terminal.
//
//   2) Production (Vercel): set FIREBASE_SERVICE_ACCOUNT_JSON_B64 to a
//      base64-encoded service account JSON. Generate via:
//      Firebase Console > Project Settings > Service Accounts > Generate New Private Key,
//      then `cat key.json | base64 -w 0` (Linux) or `base64 -i key.json` (macOS).
//
// Initialization is lazy so that `next build` (which imports route modules at
// build time to collect page data) does not require credentials to be present
// in the build environment.

let cachedApp: App | null = null;
let cachedAuth: Auth | null = null;
let cachedDb: Firestore | null = null;

function getOrInitApp(): App {
  if (cachedApp) return cachedApp;

  const existing = getApps()[0];
  if (existing) {
    cachedApp = existing;
    return existing;
  }

  const projectId = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
  const usingEmulator =
    !!process.env.FIRESTORE_EMULATOR_HOST || !!process.env.FIREBASE_AUTH_EMULATOR_HOST;

  if (usingEmulator) {
    cachedApp = initializeApp({ projectId: projectId ?? "demo-betbat" });
    return cachedApp;
  }

  const b64 = process.env.FIREBASE_SERVICE_ACCOUNT_JSON_B64;
  if (!b64) {
    throw new Error(
      "Firebase Admin SDK not configured. " +
        "For local dev, set FIRESTORE_EMULATOR_HOST and FIREBASE_AUTH_EMULATOR_HOST in .env.local. " +
        "For production, set FIREBASE_SERVICE_ACCOUNT_JSON_B64.",
    );
  }

  const credentials = JSON.parse(Buffer.from(b64, "base64").toString("utf8"));
  cachedApp = initializeApp({ credential: cert(credentials), projectId });
  return cachedApp;
}

export function getAdminAuth(): Auth {
  if (!cachedAuth) cachedAuth = getAuth(getOrInitApp());
  return cachedAuth;
}

export function getAdminDb(): Firestore {
  if (!cachedDb) cachedDb = getFirestore(getOrInitApp());
  return cachedDb;
}
