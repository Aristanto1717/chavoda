"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  approveWithdrawal,
  changeAdminUserRole,
  getAdminAuditLogs,
  getAdminMetrics,
  getAdminUsers,
  getEvents,
  getMyProfile,
  listAllWithdrawals,
  rejectWithdrawal,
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

  async function refreshTab(nextTab: AdminTab) {
    setTab(nextTab);
    if (nextTab === "withdrawals") setWithdrawals(await listAllWithdrawals("pending"));
    if (nextTab === "events") setEvents(await getEvents());
    if (nextTab === "users") setUsers(await getAdminUsers());
    if (nextTab === "audit") setAuditLogs(await getAdminAuditLogs());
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
          {events.length === 0 ? <div className="empty-state"><strong>Tidak ada event aktif</strong></div> : events.map((event) => (
            <article className="leader-row" key={event.id}><strong>{event.title}</strong><span>{event.bannerEmoji}</span></article>
          ))}
        </section>
      )}

      {tab === "users" && (
        <section className="leader-list">
          {users.map((user) => (
            <article className="leader-row" key={user.uid}>
              <strong>{user.displayName}</strong>
              <span>{user.role}</span>
              <button type="button" disabled={user.uid === currentUid} onClick={() => void handleRole(user)}>
                Jadikan {user.role === "admin" ? "User" : "Admin"}
              </button>
            </article>
          ))}
        </section>
      )}

      {tab === "audit" && (
        <section className="leader-list">
          {auditLogs.length === 0 ? <div className="empty-state"><strong>Tidak ada audit log</strong></div> : auditLogs.map((log) => (
            <article className="leader-row" key={log.id}><strong>{log.action}</strong><span>{log.targetType}:{log.targetId}</span></article>
          ))}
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
