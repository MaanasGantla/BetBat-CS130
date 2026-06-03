import { initializeApp, getApps, getApp } from "firebase/app";
import { getAuth, connectAuthEmulator } from "firebase/auth";
import {
  initializeFirestore,
  getFirestore,
  connectFirestoreEmulator,
  type Firestore,
} from "firebase/firestore";

// Fail loud at module load if any required Firebase env var is missing.
// Without this, missing vars surface as opaque auth/invalid-api-key errors
// during the first Firebase call. Better to crash early with a clear list.
const REQUIRED_FIREBASE_ENV = [
  "NEXT_PUBLIC_FIREBASE_API_KEY",
  "NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN",
  "NEXT_PUBLIC_FIREBASE_PROJECT_ID",
  "NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET",
  "NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID",
  "NEXT_PUBLIC_FIREBASE_APP_ID",
] as const;

const missingFirebaseEnv = [
  !process.env.NEXT_PUBLIC_FIREBASE_API_KEY && "NEXT_PUBLIC_FIREBASE_API_KEY",
  !process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN && "NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN",
  !process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID && "NEXT_PUBLIC_FIREBASE_PROJECT_ID",
  !process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET && "NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET",
  !process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID && "NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID",
  !process.env.NEXT_PUBLIC_FIREBASE_APP_ID && "NEXT_PUBLIC_FIREBASE_APP_ID",
].filter(Boolean) as string[];
if (missingFirebaseEnv.length > 0) {
  throw new Error(
    `Firebase client config missing required env vars: ${missingFirebaseEnv.join(", ")}. ` +
      `See web/.env.example for the full list.`,
  );
}

const firebaseConfig = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
};

const useEmulator = process.env.NEXT_PUBLIC_USE_FIREBASE_EMULATOR === "true";
const isFirstInit = getApps().length === 0;
const app = isFirstInit ? initializeApp(firebaseConfig) : getApp();

// In dev mode against the local Firestore emulator, force long-polling.
// The default WebChannel streaming transport breaks under WSL2 (and behind
// some proxies), returning 404 + CORS errors against localhost. Long-polling
// uses plain HTTP and always works locally. Must be called via
// initializeFirestore BEFORE any getFirestore call for the same app.
//
// We attempt initializeFirestore unconditionally when targeting the emulator,
// rather than gating on isFirstInit. Turbopack's HMR can re-evaluate this
// module after Firestore is already initialized for the app, which would
// otherwise leave us with a default-transport instance that fails CORS.
// initializeFirestore throws if Firestore was already initialized, in which
// case we fall back to the existing instance.
let firestore: Firestore;
if (useEmulator) {
  // initializeFirestore throws if Firestore is already initialized for this
  // app — Turbopack HMR can re-evaluate this module after the first init.
  // The catch falls back to the existing instance, which should already have
  // long-polling from the first evaluation.
  try {
    firestore = initializeFirestore(app, {
      experimentalForceLongPolling: true,
    });
  } catch {
    firestore = getFirestore(app);
  }
} else {
  firestore = getFirestore(app);
}

export const auth = getAuth(app);
export const db = firestore;

// Route both SDKs to the local emulator when the dev flag is set. The emulator
// binds to 0.0.0.0 (per firebase.json) so connections via "localhost" succeed
// regardless of the host platform's loopback resolution. The connect calls
// throw if invoked twice on the same instance — tolerate that since HMR can
// re-import this module.
if (useEmulator) {
  try {
    connectAuthEmulator(auth, "http://localhost:9099", { disableWarnings: true });
  } catch {
    /* already connected */
  }
  try {
    connectFirestoreEmulator(db, "localhost", 8080);
  } catch {
    /* already connected */
  }
}
