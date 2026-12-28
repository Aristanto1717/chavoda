"use client";

import { onAuthStateChanged, type User } from "firebase/auth";
import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { ensureProfile } from "@/lib/api";
import { auth } from "@/lib/firebase";
import { enablePushNotifications, pushNotificationsEnabled } from "@/lib/pushNotifications";

export interface AuthContextValue {
  user: User | null;
  loading: boolean;
  profileError: string | null;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(() => auth?.currentUser ?? null);
  const [loading, setLoading] = useState(() => auth !== null);
  const [profileError, setProfileError] = useState<string | null>(
    () => auth ? null : "Firebase is not configured."
  );
  const initializedUsers = useRef(new Set<string>());

  useEffect(() => {
    if (!auth) return;
    const firebaseAuth = auth;

    let active = true;
    const unsubscribe = onAuthStateChanged(firebaseAuth, (currentUser) => {
      if (!active) return;

      setUser(currentUser);
      setProfileError(null);

      if (!currentUser) {
        initializedUsers.current.clear();
        setLoading(false);
        return;
      }

      if (pushNotificationsEnabled()) {
        void enablePushNotifications().catch(() => undefined);
      }

      if (!initializedUsers.current.has(currentUser.uid)) {
        initializedUsers.current.add(currentUser.uid);
        void ensureProfile().catch((error: unknown) => {
          console.error("Chavoda profile initialization failed:", error);
          if (active && firebaseAuth.currentUser?.uid === currentUser.uid) {
            setProfileError(
              error instanceof Error
                ? error.message
                : "Profile initialization failed."
            );
          }
        });
      }

      setLoading(false);
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  return (
    <AuthContext.Provider value={{ user, loading, profileError }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used inside AuthProvider.");
  }
  return context;
}
