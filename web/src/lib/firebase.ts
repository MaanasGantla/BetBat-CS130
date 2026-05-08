import { initializeApp, getApps, getApp } from "firebase/app";
import { getAuth, connectAuthEmulator } from "firebase/auth";
import {
  initializeFirestore,
  getFirestore,
  connectFirestoreEmulator,
  type Firestore,
} from "firebase/firestore";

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
let firestore: Firestore;
if (isFirstInit && useEmulator) {
  firestore = initializeFirestore(app, {
    experimentalForceLongPolling: true,
  });
} else {
  firestore = getFirestore(app);
}

export const auth = getAuth(app);
export const db = firestore;

// Route both SDKs to the local emulator when the dev flag is set. The emulator
// binds to 0.0.0.0 (per firebase.json) so connections via "localhost" succeed
// regardless of the host platform's loopback resolution.
if (isFirstInit && useEmulator) {
  connectAuthEmulator(auth, "http://localhost:9099", { disableWarnings: true });
  connectFirestoreEmulator(db, "localhost", 8080);
}
