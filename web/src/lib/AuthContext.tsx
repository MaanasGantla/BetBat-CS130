"use client";

import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  type User,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  GoogleAuthProvider,
} from "firebase/auth";
import { doc, getDoc, setDoc, serverTimestamp } from "firebase/firestore";
import { auth, db } from "./firebase";

interface AuthContextType {
  user: User | null;
  loading: boolean;
  signInWithGoogle: () => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  // Tracks the uid we've already done the first-sign-in getDoc/setDoc for.
  // onAuthStateChanged fires on every token refresh (~1h); without this guard
  // we'd issue a redundant Firestore read on every refresh.
  const initializedUidRef = useRef<string | null>(null);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      if (firebaseUser && initializedUidRef.current !== firebaseUser.uid) {
        initializedUidRef.current = firebaseUser.uid;
        const userRef = doc(db, "users", firebaseUser.uid);
        const snap = await getDoc(userRef);
        if (!snap.exists()) {
          // Field set must match the hasOnly() whitelist in firestore.rules
          // for users/{uid} create — see PR #48.
          // balance: 1000 is also required by the users/{uid} create rule.
          await setDoc(userRef, {
            username: firebaseUser.displayName ?? "Anonymous",
            avatarUrl: firebaseUser.photoURL ?? "",
            balance: 1000,
            groupIds: [],
            created_at: serverTimestamp(),
          });
        }
      } else if (!firebaseUser) {
        initializedUidRef.current = null;
      }
      setUser(firebaseUser);
      setLoading(false);
    });
    return unsubscribe;
  }, []);

  async function signInWithGoogle() {
    const provider = new GoogleAuthProvider();
    await signInWithPopup(auth, provider);
  }

  async function logout() {
    await signOut(auth);
  }

  return (
    <AuthContext.Provider value={{ user, loading, signInWithGoogle, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}
