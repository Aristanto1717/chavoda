"use client";

import { useEffect, useState } from "react";
import { CheckCheck } from "lucide-react";
import { useRouter } from "next/navigation";
import { acceptPartyRoomInvite, declinePartyRoomInvite, getNotifications, joinPartyRoom, markAllNotificationsRead, markNotificationRead, type NotificationItem } from "@/lib/api";
import { useAppServices } from "@/components/layout/AppShell";
import LoadingSkeleton from "@/components/ui/LoadingSkeleton";
import EmptyState from "@/components/ui/EmptyState";
import ErrorState from "@/components/ui/ErrorState";

function relativeTime(value: unknown): string {
  if (typeof value !== "string") return "Baru saja";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Baru saja";
  const minutes = Math.max(0, Math.floor((Date.now() - date.getTime()) / 60000));
  if (minutes < 1) return "Baru saja";
  if (minutes < 60) return `${minutes} menit lalu`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} jam lalu`;
  const days = Math.floor(hours / 24);
  return `${days} hari lalu`;
}

export default function NotificationsPage() {
  const router = useRouter();
  const { notify, refreshUnreadNotifications } = useAppServices();
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyInviteId, setBusyInviteId] = useState<string | null>(null);

  async function refresh() {
    setLoading(true);
    setError(null);
    try { setItems(await getNotifications()); } catch { setError("Notifikasi belum dapat dimuat."); } finally { setLoading(false); }
  }

  useEffect(() => {
    void getNotifications()
      .then(setItems)
      .catch(() => setError("Notifikasi belum dapat dimuat."))
      .finally(() => setLoading(false));
  }, []);

  async function readItem(item: NotificationItem) {
    if (!item.read) {
      try {
        await markNotificationRead(item.id);
        setItems((current) => current.map((entry) => entry.id === item.id ? { ...entry, read: true } : entry));
        await refreshUnreadNotifications();
      } catch {
        notify("Notifikasi belum dapat ditandai dibaca");
      }
    }
  }

  async function readAll() {
    try {
      await markAllNotificationsRead();
      setItems((current) => current.map((item) => ({ ...item, read: true })));
      await refreshUnreadNotifications();
      notify("Semua notifikasi ditandai dibaca");
    } catch {
      notify("Notifikasi belum dapat ditandai dibaca");
    }
  }

  async function acceptInvite(item: NotificationItem, roomId: string) {
    setBusyInviteId(item.id);
    try {
      await acceptPartyRoomInvite(roomId);
      await joinPartyRoom(roomId);
      await markNotificationRead(item.id);
      setItems((current) => current.map((entry) => entry.id === item.id ? { ...entry, read: true } : entry));
      await refreshUnreadNotifications();
      router.push(`/rooms/${encodeURIComponent(roomId)}`);
    } catch (requestError) {
      notify(requestError instanceof Error ? requestError.message : "Undangan belum dapat diterima");
    } finally {
      setBusyInviteId(null);
    }
  }

  async function declineInvite(item: NotificationItem, roomId: string) {
    setBusyInviteId(item.id);
    try {
      await declinePartyRoomInvite(roomId);
      await markNotificationRead(item.id);
      setItems((current) => current.map((entry) => entry.id === item.id ? { ...entry, read: true } : entry));
      await refreshUnreadNotifications();
      notify("Undangan ditolak");
    } catch (requestError) {
      notify(requestError instanceof Error ? requestError.message : "Undangan belum dapat ditolak");
    } finally {
      setBusyInviteId(null);
    }
  }

  async function viewInvite(item: NotificationItem, roomId: string) {
    try {
      await readItem(item);
      router.push(`/rooms/${encodeURIComponent(roomId)}`);
    } catch (requestError) {
      notify(requestError instanceof Error ? requestError.message : "Notifikasi belum dapat dibuka");
    }
  }

  return (
    <>
      <div className="section-row notification-heading"><h1>Notifikasi</h1><button type="button" onClick={() => void readAll()}><CheckCheck size={15} /> Tandai semua dibaca</button></div>
      <section className="notification-list">
        {loading ? <LoadingSkeleton count={5} /> : error ? <ErrorState message={error} onRetry={() => void refresh()} /> : items.length === 0 ? (
          <EmptyState title="Belum ada notifikasi" description="Aktivitas reward dan gift akan muncul di sini." />
        ) : items.map((item) => {
          const roomId = item.type === "room_invite" && typeof item.data?.roomId === "string" ? item.data.roomId : null;
          const inviteBusy = busyInviteId === item.id;
          return (
            <article className="notification-card" key={item.id}>
              <button type="button" className={`notification-item ${item.read ? "" : "notification-unread"}`} onClick={() => void readItem(item)}>
                {!item.read && <i className="notification-unread-dot" />}
                <span><strong>{item.title}</strong><small>{item.body}</small><time>{relativeTime(item.createdAt)}</time></span>
              </button>
              {roomId && <div className="notification-invite-actions">
                <button type="button" disabled={inviteBusy} onClick={() => void viewInvite(item, roomId)}>Lihat Room</button>
                <button type="button" disabled={inviteBusy} onClick={() => void acceptInvite(item, roomId)}>{inviteBusy ? "Memproses..." : "Terima & buka room"}</button>
                <button type="button" disabled={inviteBusy} onClick={() => void declineInvite(item, roomId)}>Tolak</button>
              </div>}
            </article>
          );
        })}
      </section>
    </>
  );
}
