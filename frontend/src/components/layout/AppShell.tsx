"use client";

import { Bell, ChevronRight, Mic2 } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import BottomNav from "./BottomNav";
import { useAuth } from "@/context/AuthContext";
import {
  getMyWallet,
  getPartyRoom,
  getUnreadNotificationCount,
  leavePartyRoom,
  ApiError,
  type ApiWallet,
  type PartyRoomDetail
} from "@/lib/api";

interface RoomSession {
  roomId: string;
  detail: PartyRoomDetail;
  minimized: boolean;
}

interface BubblePosition {
  x: number;
  y: number;
}

const BUBBLE_STORAGE_KEY = "chavoda-party-room-bubble-position";
const BUBBLE_SIZE = 80;

function clampBubblePosition(position: BubblePosition): BubblePosition {
  return {
    x: Math.max(8, Math.min(position.x, window.innerWidth - BUBBLE_SIZE - 8)),
    y: Math.max(8, Math.min(position.y, window.innerHeight - BUBBLE_SIZE - 8))
  };
}

function getInitialBubblePosition(): BubblePosition | null {
  if (typeof window === "undefined") return null;
  const defaultPosition = clampBubblePosition({
    x: window.innerWidth - BUBBLE_SIZE - 18,
    y: window.innerHeight - BUBBLE_SIZE - 102
  });
  try {
    const saved = window.localStorage.getItem(BUBBLE_STORAGE_KEY);
    if (!saved) return defaultPosition;
    const parsed: unknown = JSON.parse(saved);
    if (
      typeof parsed === "object"
      && parsed !== null
      && "x" in parsed
      && "y" in parsed
      && typeof parsed.x === "number"
      && typeof parsed.y === "number"
      && Number.isFinite(parsed.x)
      && Number.isFinite(parsed.y)
    ) {
      return clampBubblePosition({ x: parsed.x, y: parsed.y });
    }
  } catch {
    return defaultPosition;
  }
  return defaultPosition;
}

interface AppServices {
  notify: (message: string) => void;
  wallet: ApiWallet | null;
  walletLoading: boolean;
  refreshWallet: () => Promise<ApiWallet | null>;
  unreadNotifications: number;
  refreshUnreadNotifications: () => Promise<void>;
  roomSession: RoomSession | null;
  roomSyncError: string;
  registerRoomSession: (detail: PartyRoomDetail) => void;
  updateRoomSession: (detail: PartyRoomDetail) => void;
  minimizeRoomSession: () => void;
  restoreRoomSession: () => void;
  clearRoomSession: () => void;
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
  const router = useRouter();
  const isPartyRoomPage = pathname.startsWith("/rooms/") && pathname !== "/rooms/create";
  const { user } = useAuth();
  const [walletResult, setWalletResult] = useState<{ uid: string; wallet: ApiWallet | null } | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [roomSession, setRoomSession] = useState<RoomSession | null>(null);
  const [roomSyncError, setRoomSyncError] = useState("");
  const [miniRoomBusy, setMiniRoomBusy] = useState(false);
  const [bubblePosition, setBubblePosition] = useState<BubblePosition | null>(getInitialBubblePosition);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const roomSessionRef = useRef(roomSession);
  const roomRefreshInFlight = useRef(false);
  const bubbleDragRef = useRef<{ pointerId: number; startX: number; startY: number; originX: number; originY: number } | null>(null);
  const bubbleDidDragRef = useRef(false);
  const suppressBubbleClickRef = useRef(false);

  useEffect(() => {
    roomSessionRef.current = roomSession;
  }, [roomSession]);

  useEffect(() => {
    const onResize = () => setBubblePosition((position) => position ? clampBubblePosition(position) : getInitialBubblePosition());
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  useEffect(() => {
    if (!bubblePosition) return;
    try {
      window.localStorage.setItem(BUBBLE_STORAGE_KEY, JSON.stringify(bubblePosition));
    } catch {
      // Keep the bubble usable when browser storage is disabled.
    }
  }, [bubblePosition]);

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

  const registerRoomSession = useCallback((detail: PartyRoomDetail) => {
    setRoomSession((current) => ({
      roomId: detail.room.id,
      detail,
      minimized: current?.roomId === detail.room.id ? current.minimized : false
    }));
    setRoomSyncError("");
  }, []);

  const updateRoomSession = useCallback((detail: PartyRoomDetail) => {
    setRoomSession((current) => current?.roomId === detail.room.id
      ? { ...current, detail }
      : current);
    setRoomSyncError("");
  }, []);

  const minimizeRoomSession = useCallback(() => {
    setRoomSession((current) => current ? { ...current, minimized: true } : current);
  }, []);

  const restoreRoomSession = useCallback(() => {
    setRoomSession((current) => current ? { ...current, minimized: false } : current);
  }, []);

  const clearRoomSession = useCallback(() => {
    setRoomSession(null);
    setRoomSyncError("");
  }, []);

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

    const refreshRoom = async () => {
      const active = roomSessionRef.current;
      if (!active || document.visibilityState !== "visible" || roomRefreshInFlight.current) return;
      roomRefreshInFlight.current = true;
      try {
        const detail = await getPartyRoom(active.roomId);
        if (!detail.room.isLive || !detail.members.some((member) => member.uid === user.uid)) {
          setRoomSession((current) => current?.roomId === active.roomId ? null : current);
          setRoomSyncError("");
          notify(detail.room.isLive ? "Keanggotaan room sudah berakhir." : "Room sudah ditutup.");
          return;
        }
        setRoomSession((current) => current?.roomId === active.roomId
          ? { ...current, detail }
          : current);
        setRoomSyncError("");
      } catch (error) {
        if (error instanceof ApiError && (error.status === 403 || error.status === 404)) {
          setRoomSession((current) => current?.roomId === active.roomId ? null : current);
          setRoomSyncError("");
          notify("Akses ke room sudah berakhir.");
          return;
        }
        setRoomSyncError(error instanceof Error ? error.message : "Sinkronisasi room tertunda.");
      } finally {
        roomRefreshInFlight.current = false;
      }
    };
    const interval = window.setInterval(() => { void refreshRoom(); }, 3000);
    const onVisibilityChange = () => { if (document.visibilityState === "visible") void refreshRoom(); };
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [notify, user]);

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
  const leaveMiniRoom = async () => {
    if (!roomSession || miniRoomBusy) return;
    if (!window.confirm("Keluar dari party room?")) return;
    setMiniRoomBusy(true);
    try {
      await leavePartyRoom(roomSession.roomId);
      clearRoomSession();
      notify("Keluar dari room");
    } catch (error) {
      notify(error instanceof Error ? error.message : "Gagal keluar room");
    } finally {
      setMiniRoomBusy(false);
    }
  };

  const handleBubblePointerDown = (event: ReactPointerEvent<HTMLElement>) => {
    if (event.button !== 0 || (event.target instanceof Element && event.target.closest(".room-mini-player-leave"))) return;
    const position = bubblePosition ?? clampBubblePosition({
      x: window.innerWidth - BUBBLE_SIZE - 18,
      y: window.innerHeight - BUBBLE_SIZE - 102
    });
    bubbleDragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      originX: position.x,
      originY: position.y
    };
    bubbleDidDragRef.current = false;
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const handleBubblePointerMove = (event: ReactPointerEvent<HTMLElement>) => {
    const drag = bubbleDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const deltaX = event.clientX - drag.startX;
    const deltaY = event.clientY - drag.startY;
    if (Math.abs(deltaX) > 4 || Math.abs(deltaY) > 4) bubbleDidDragRef.current = true;
    setBubblePosition(clampBubblePosition({ x: drag.originX + deltaX, y: drag.originY + deltaY }));
  };

  const handleBubblePointerUp = (event: ReactPointerEvent<HTMLElement>) => {
    if (bubbleDragRef.current?.pointerId !== event.pointerId) return;
    bubbleDragRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    if (bubbleDidDragRef.current) {
      suppressBubbleClickRef.current = true;
      window.setTimeout(() => { suppressBubbleClickRef.current = false; }, 0);
    }
  };

  return (
    <AppServicesContext.Provider value={{
      notify,
      wallet,
      walletLoading,
      refreshWallet,
      unreadNotifications,
      refreshUnreadNotifications,
      roomSession,
      roomSyncError,
      registerRoomSession,
      updateRoomSession,
      minimizeRoomSession,
      restoreRoomSession,
      clearRoomSession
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
          <section className={`screen-content${isPartyRoomPage ? " screen-content-room" : ""}${roomSession?.minimized ? " screen-content-mini-room" : ""}`}>{children}</section>
          {!isPartyRoomPage && <BottomNav />}
        </div>
        {roomSession?.minimized && !isPartyRoomPage && (
          <aside
            className="room-mini-player-bubble"
            aria-label={`Party Room ${roomSession.detail.room.name}`}
            style={bubblePosition ? {
              left: bubblePosition.x,
              top: bubblePosition.y,
              right: "auto",
              bottom: "auto"
            } : undefined}
            onPointerDown={handleBubblePointerDown}
            onPointerMove={handleBubblePointerMove}
            onPointerUp={handleBubblePointerUp}
            onPointerCancel={handleBubblePointerUp}
          >
            <button
              type="button"
              className="room-mini-player-restore"
              aria-label={`Kembali ke ${roomSession.detail.room.name}`}
              title={`${roomSession.detail.room.name} · seret untuk memindahkan`}
              disabled={miniRoomBusy}
              onClick={() => {
                if (suppressBubbleClickRef.current) return;
                restoreRoomSession();
                router.push(`/rooms/${encodeURIComponent(roomSession.roomId)}`);
              }}
            >
              <span className="room-mini-player-live"><i />LIVE</span>
              <Mic2 size={26} />
              <small>{roomSession.detail.seats.filter((seat) => seat.status === "occupied").length}/10</small>
            </button>
            <button
              type="button"
              className="room-mini-player-leave"
              aria-label="Keluar dari room"
              title="Keluar dari room"
              disabled={miniRoomBusy}
              onClick={() => void leaveMiniRoom()}
            >×</button>
          </aside>
        )}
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
