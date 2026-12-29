"use client";

import { Bell, ChevronRight, Mic2 } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import BottomNav from "./BottomNav";
import { useAuth } from "@/context/AuthContext";
import { getMyWallet, getUnreadNotificationCount, type ApiWallet } from "@/lib/api";

interface AppServices {
  notify: (message: string) => void;
  wallet: ApiWallet | null;
  walletLoading: boolean;
  refreshWallet: () => Promise<ApiWallet | null>;
  unreadNotifications: number;
  refreshUnreadNotifications: () => Promise<void>;
}

const AppServicesContext = createContext<AppServices | null>(null);

export function useAppServices(): AppServices {
  const context = useContext(AppServicesContext);
  if (!context) throw new Error("useAppServices must be used inside AppShell.");
  return context;
}

function formatCredit(value: number | undefined): string {
  return value === undefined ? "0" : new Intl.NumberFormat("id-ID").format(value);
}

export default function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const isPartyRoomPage = pathname.startsWith("/rooms/") && pathname !== "/rooms/create";
  const { user } = useAuth();
  const [walletResult, setWalletResult] = useState<{ uid: string; wallet: ApiWallet | null } | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const notify = useCallback((message: string) => {
    setToast(message);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setToast(null), 2400);
  }, []);

  const refreshWallet = useCallback(async (): Promise<ApiWallet | null> => {
    if (!user) return null;
    const result = await getMyWallet();
    setWalletResult({ uid: user.uid, wallet: result });
    return result;
  }, [user]);

  const refreshUnreadNotifications = useCallback(async (): Promise<void> => {
    if (!user) {
      setUnreadNotifications(0);
      return;
    }
    try {
      setUnreadNotifications(await getUnreadNotificationCount());
    } catch { /* retain the last known count when the API is temporarily unavailable */ }
  }, [user]);

  useEffect(() => {
    if (!user) return;
    let mounted = true;
    void getMyWallet()
      .then((result) => {
        if (mounted) setWalletResult({ uid: user.uid, wallet: result });
      })
      .catch(() => {
        if (mounted) setWalletResult({ uid: user.uid, wallet: null });
      });

    return () => { mounted = false; };
  }, [user]);

  useEffect(() => {
    if (!user) return;
    void getUnreadNotificationCount()
      .then(setUnreadNotifications)
      .catch(() => undefined);
    const timer = window.setInterval(() => {
      void getUnreadNotificationCount()
        .then(setUnreadNotifications)
        .catch(() => undefined);
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [user]);

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  const wallet = user && walletResult?.uid === user.uid ? walletResult.wallet : null;
  const walletLoading = Boolean(user && walletResult?.uid !== user.uid);

  return (
    <AppServicesContext.Provider value={{
      notify,
      wallet,
      walletLoading,
      refreshWallet,
      unreadNotifications,
      refreshUnreadNotifications,
    }}>
      <main className={`chavoda-app${isPartyRoomPage ? " chavoda-app-room" : ""}`}>
        <div className={`app-shell${isPartyRoomPage ? " app-shell-room" : ""}`}>
          {!isPartyRoomPage && <header className="app-header">
            <Link href="/dashboard" className="brand-lockup" aria-label="Chavoda Beranda">
              <span className="brand-mark"><Mic2 size={20} strokeWidth={2.5} /></span>
              <span><strong>CHAVODA</strong><small>Chat Voice Dating</small></span>
            </Link>
            <div className="header-actions">
              <Link href="/notifications" className="icon-button" aria-label="Notifikasi">
                <Bell size={19} />{unreadNotifications > 0 && <i className="notification-dot"><b>{unreadNotifications > 9 ? "9+" : unreadNotifications}</b></i>}
              </Link>
              <Link href="/wallet" className="wallet-pill">
                <span className="coin-mark">P</span>
                <span><small>Gift Credit</small><strong>{walletLoading ? "…" : formatCredit(wallet?.giftCredit)}</strong></span>
                <ChevronRight size={15} />
              </Link>
            </div>
          </header>}
          <section className={`screen-content${isPartyRoomPage ? " screen-content-room" : ""}`}>{children}</section>
          {!isPartyRoomPage && <BottomNav />}
        </div>
        {toast && (
          <div className="app-toast" role="status" aria-live="polite">
            <span><Mic2 size={14} /></span>{toast}
            <button onClick={() => setToast(null)} aria-label="Tutup notifikasi">×</button>
          </div>
        )}
      </main>
    </AppServicesContext.Provider>
  );
}
