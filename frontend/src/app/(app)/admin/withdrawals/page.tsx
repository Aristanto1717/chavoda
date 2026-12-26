"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Check, X } from "lucide-react";
import {
  approveWithdrawal,
  getMyProfile,
  listAllWithdrawals,
  rejectWithdrawal,
  type WithdrawalRequest,
} from "@/lib/api";
import { useAppServices } from "@/components/layout/AppShell";
import { PageTitle } from "@/components/ui/ChavodaUI";
import { formatNumber } from "@/components/ui/format";

export default function AdminWithdrawalsPage() {
  const router = useRouter();
  const { notify } = useAppServices();
  const [authorized, setAuthorized] = useState(false);
  const [loading, setLoading] = useState(true);
  const [items, setItems] = useState<WithdrawalRequest[]>([]);

  async function refresh() {
    setItems(await listAllWithdrawals("pending"));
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
        setAuthorized(true);
        await refresh();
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
    await refresh();
  }

  async function handleReject(id: string) {
    const reason = window.prompt("Alasan penolakan (opsional)")?.trim();
    await rejectWithdrawal(id, reason || undefined);
    notify("Penarikan ditolak dan saldo dikembalikan");
    await refresh();
  }

  if (loading) return <div className="withdrawal-admin-state">Memuat...</div>;
  if (!authorized) return null;

  return (
    <>
      <PageTitle eyebrow="ADMIN CHAVODA" title="Penarikan Reward" subtitle="Review permintaan penarikan pending." />
      <section className="withdrawal-admin-list">
        {items.length === 0 ? (
          <div className="empty-state"><strong>Tidak ada permintaan pending</strong></div>
        ) : items.map((item) => (
          <article className="withdrawal-admin-row" key={item.id}>
            <span><strong>{formatNumber(item.amount)} PI</strong><small>{item.method === "pi_wallet" ? "Pi Wallet" : "Bank Transfer"} · {item.accountRefMasked}</small></span>
            <span className="withdrawal-admin-actions">
              <button type="button" onClick={() => void handleApprove(item.id)} aria-label="Setujui"><Check size={16} /></button>
              <button type="button" onClick={() => void handleReject(item.id)} aria-label="Tolak"><X size={16} /></button>
            </span>
          </article>
        ))}
      </section>
    </>
  );
}
