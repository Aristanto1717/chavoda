"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  approveWithdrawal,
  changeAdminUserRole,
  getAdminAuditLogs,
  getAdminAuditLogsPage,
  getAdminMetrics,
  getAdminUsers,
  getAdminUsersPage,
  getAdminEvents,
  getMyProfile,
  listAllWithdrawals,
  rejectWithdrawal,
  createEvent,
  updateEvent,
  deleteEvent,
  type AdminAuditLog,
  type AdminUser,
  type ChavodaEvent,
  type WithdrawalRequest,
} from "@/lib/api";
import { useAppServices } from "@/components/layout/AppShell";
import { PageTitle } from "@/components/ui/ChavodaUI";

type AdminTab = "withdrawals" | "events" | "users" | "audit" | "metrics";

export default function AdminPage() {
  const router = useRouter();
  const { notify } = useAppServices();
  const [authorized, setAuthorized] = useState(false);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<AdminTab>("withdrawals");
  const [withdrawals, setWithdrawals] = useState<WithdrawalRequest[]>([]);
  const [events, setEvents] = useState<ChavodaEvent[]>([]);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [auditLogs, setAuditLogs] = useState<AdminAuditLog[]>([]);
  const [metrics, setMetrics] = useState<Record<string, number | boolean>>({});
  const [currentUid, setCurrentUid] = useState("");
  const [usersCursor, setUsersCursor] = useState<string | null>(null);
  const [auditCursor, setAuditCursor] = useState<string | null>(null);
  const [eventsCursor, setEventsCursor] = useState<string | null>(null);
  const [usersRole, setUsersRole] = useState<"" | "admin" | "user">("");
  const [auditAction, setAuditAction] = useState("");
  const [eventTitle, setEventTitle] = useState("");
  const [eventDescription, setEventDescription] = useState("");
  const [eventStart, setEventStart] = useState("");
  const [eventEnd, setEventEnd] = useState("");
  const [eventEmoji, setEventEmoji] = useState("🎉");

  async function refreshTab(nextTab: AdminTab) {
    setTab(nextTab);
    if (nextTab === "withdrawals") setWithdrawals(await listAllWithdrawals("pending"));
    if (nextTab === "events") {
      const page = await getAdminEvents();
      setEvents(page.items);
      setEventsCursor(page.nextCursor);
    }
    if (nextTab === "users") {
      const page = await getAdminUsersPage(20, undefined, usersRole || undefined);
      setUsers(page.items);
      setUsersCursor(page.nextCursor);
    }
    if (nextTab === "audit") {
      const page = await getAdminAuditLogsPage(20, undefined, auditAction || undefined);
      setAuditLogs(page.items);
      setAuditCursor(page.nextCursor);
    }
    if (nextTab === "metrics") setMetrics(await getAdminMetrics());
  }

  useEffect(() => {
    let active = true;
    void getMyProfile()
      .then(async (profile) => {
        if (!active) return;
        if (profile.user.role !== "admin") {
          router.replace("/dashboard");
          return;
        }
        setCurrentUid(profile.user.uid ?? "");
        setAuthorized(true);
        await refreshTab("withdrawals");
      })
      .catch(() => {
        if (active) router.replace("/dashboard");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [router]);

  async function handleApprove(id: string) {
    await approveWithdrawal(id);
    notify("Penarikan disetujui");
    await refreshTab("withdrawals");
  }

  async function handleReject(id: string) {
    const reason = window.prompt("Alasan penolakan (opsional)")?.trim();
    await rejectWithdrawal(id, reason || undefined);
    notify("Penarikan ditolak");
    await refreshTab("withdrawals");
  }

  async function handleRole(user: AdminUser) {
    const nextRole = user.role === "admin" ? "user" : "admin";
    if (!window.confirm(`Ubah role ${user.displayName} menjadi ${nextRole}?`)) return;
    await changeAdminUserRole(user.uid, nextRole);
    await refreshTab("users");
  }

  async function handleCreateEvent() {
    if (!eventTitle.trim() || !eventDescription.trim() || !eventStart || !eventEnd) {
      notify("Lengkapi semua field event");
      return;
    }
    await createEvent({
      title: eventTitle,
      description: eventDescription,
      startAt: new Date(eventStart).toISOString(),
      endAt: new Date(eventEnd).toISOString(),
      bannerEmoji: eventEmoji,
      isActive: true
    });
    notify("Event dibuat");
    setEventTitle("");
    setEventDescription("");
    await refreshTab("events");
  }

  async function handleToggleEvent(event: ChavodaEvent) {
    await updateEvent(event.id, { isActive: !event.isActive });
    notify(event.isActive ? "Event dinonaktifkan" : "Event diaktifkan");
    await refreshTab("events");
  }

  async function handleDeleteEvent(id: string) {
    if (!window.confirm("Hapus event ini? Tindakan ini tidak dapat dibatalkan.")) return;
    await deleteEvent(id);
    notify("Event dihapus");
    await refreshTab("events");
  }

  if (loading) return <div className="withdrawal-admin-state">Memuat panel admin...</div>;
  if (!authorized) return null;

  return (
    <>
      <PageTitle eyebrow="ADMIN CHAVODA" title="Panel Admin" subtitle="Kelola operasi dan monitoring." />
      <div className="admin-tabs" role="tablist">
        {([
          ["withdrawals", "Penarikan"],
          ["events", "Events"],
          ["users", "Users"],
          ["audit", "Audit Logs"],
          ["metrics", "Metrics"],
        ] as Array<[AdminTab, string]>).map(([key, label]) => (
          <button type="button" role="tab" aria-selected={tab === key} className={tab === key ? "selected" : ""} key={key} onClick={() => void refreshTab(key)}>{label}</button>
        ))}
      </div>

      {tab === "withdrawals" && (
        <section className="withdrawal-admin-list">
          {withdrawals.length === 0 ? <div className="empty-state"><strong>Tidak ada permintaan pending</strong></div> : withdrawals.map((item) => (
            <article className="withdrawal-admin-row" key={item.id}>
              <span><strong>{item.amount} PI</strong><small>{item.method}</small></span>
              <span className="withdrawal-admin-actions">
                <button type="button" onClick={() => void handleApprove(item.id)}>Setujui</button>
                <button type="button" onClick={() => void handleReject(item.id)}>Tolak</button>
              </span>
            </article>
          ))}
        </section>
      )}

      {tab === "events" && (
        <section className="leader-list">
          <article className="pi-form-card" aria-label="Buat event">
            <input value={eventTitle} onChange={(e) => setEventTitle(e.target.value)} placeholder="Judul event" maxLength={100} />
            <input value={eventDescription} onChange={(e) => setEventDescription(e.target.value)} placeholder="Deskripsi" maxLength={500} />
            <input type="datetime-local" value={eventStart} onChange={(e) => setEventStart(e.target.value)} />
            <input type="datetime-local" value={eventEnd} onChange={(e) => setEventEnd(e.target.value)} />
            <input value={eventEmoji} onChange={(e) => setEventEmoji(e.target.value)} placeholder="Emoji" maxLength={16} />
            <button type="button" onClick={() => void handleCreateEvent()}>Buat Event</button>
          </article>
          {events.length === 0 ? <div className="empty-state"><strong>Tidak ada event</strong></div> : events.map((event) => (
            <article className="leader-row" key={event.id}>
              <strong>{event.title}</strong>
              <span>{event.bannerEmoji} · {event.isActive ? "Aktif" : "Nonaktif"}</span>
              <button type="button" onClick={() => void handleToggleEvent(event)}>{event.isActive ? "Nonaktifkan" : "Aktifkan"}</button>
              <button type="button" onClick={() => void handleDeleteEvent(event.id)}>Hapus</button>
            </article>
          ))}
          {eventsCursor && <button type="button" onClick={async () => { const page = await getAdminEvents(20, eventsCursor); setEvents((current) => [...current, ...page.items]); setEventsCursor(page.nextCursor); }}>Muatan berikutnya</button>}
        </section>
      )}

      {tab === "users" && (
        <section className="leader-list">
          <select value={usersRole} onChange={(e) => { const role = e.target.value as "" | "admin" | "user"; setUsersRole(role); void getAdminUsersPage(20, undefined, role || undefined).then((page) => { setUsers(page.items); setUsersCursor(page.nextCursor); }); }}>
            <option value="">Semua role</option>
            <option value="user">User</option>
            <option value="admin">Admin</option>
          </select>
          {users.map((user) => (
            <article className="leader-row" key={user.uid}>
              <strong>{user.displayName}</strong>
              <span>{user.role}</span>
              <button type="button" disabled={user.uid === currentUid} onClick={() => void handleRole(user)}>
                Jadikan {user.role === "admin" ? "User" : "Admin"}
              </button>
            </article>
          ))}
          {usersCursor && <button type="button" onClick={async () => { const page = await getAdminUsersPage(20, usersCursor, usersRole || undefined); setUsers((current) => [...current, ...page.items]); setUsersCursor(page.nextCursor); }}>Muatan berikutnya</button>}
        </section>
      )}

      {tab === "audit" && (
        <section className="leader-list">
          <input value={auditAction} onChange={(e) => setAuditAction(e.target.value)} placeholder="Filter action" />
          <button type="button" onClick={async () => { const page = await getAdminAuditLogsPage(20, undefined, auditAction.trim() || undefined); setAuditLogs(page.items); setAuditCursor(page.nextCursor); }}>Filter</button>
          {auditLogs.length === 0 ? <div className="empty-state"><strong>Tidak ada audit log</strong></div> : auditLogs.map((log) => (
            <article className="leader-row" key={log.id}><strong>{log.action}</strong><span>{log.targetType}:{log.targetId}</span></article>
          ))}
          {auditCursor && <button type="button" onClick={async () => { const page = await getAdminAuditLogsPage(20, auditCursor, auditAction.trim() || undefined); setAuditLogs((current) => [...current, ...page.items]); setAuditCursor(page.nextCursor); }}>Muatan berikutnya</button>}
        </section>
      )}

      {tab === "metrics" && (
        <section className="leader-list">
          {Object.entries(metrics).map(([key, value]) => (
            <article className="leader-row" key={key}><strong>{key}</strong><span>{String(value)}</span></article>
          ))}
        </section>
      )}
    </>
  );
}
