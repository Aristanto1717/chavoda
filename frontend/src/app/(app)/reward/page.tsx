"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Banknote, Send } from "lucide-react";
import { useAppServices } from "@/components/layout/AppShell";
import { PageTitle } from "@/components/ui/ChavodaUI";
import { formatNumber } from "@/components/ui/format";
import {
  ApiError,
  getMyWithdrawals,
  getRewardRules,
  type RewardRule,
  requestWithdraw,
  type WithdrawalMethod,
  type WithdrawalRequest,
} from "@/lib/api";

const dateFormatter = new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeStyle: "short" });

function formatDate(value: unknown): string {
  if (typeof value !== "string") return "Tanggal tidak tersedia";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Tanggal tidak tersedia" : dateFormatter.format(date);
}

export default function RewardPage() {
  const { wallet, walletLoading, refreshWallet, notify } = useAppServices();
  const [amount, setAmount] = useState("1");
  const [method, setMethod] = useState<WithdrawalMethod>("pi_wallet");
  const [accountRef, setAccountRef] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [withdrawals, setWithdrawals] = useState<WithdrawalRequest[]>([]);
  const [rules, setRules] = useState<RewardRule[]>([]);

  async function refreshWithdrawals() {
    setWithdrawals(await getMyWithdrawals());
  }

  useEffect(() => {
    void getMyWithdrawals()
      .then(setWithdrawals)
      .catch(() => setWithdrawals([]));
    void getRewardRules()
      .then(setRules)
      .catch(() => setRules([]));
  }, []);

  const parsedAmount = Number(amount);
  const validAmount = Number.isSafeInteger(parsedAmount) && parsedAmount > 0;
  const balance = wallet?.withdrawableReward ?? 0;
  const canSubmit = validAmount && parsedAmount <= balance && accountRef.trim().length > 0 && accountRef.trim().length <= 120 && !submitting;

  async function submitWithdrawal(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSubmit) return;

    setSubmitting(true);
    setError(null);
    try {
      await requestWithdraw({
        amount: parsedAmount,
        method,
        accountRef: accountRef.trim(),
        idempotencyKey: crypto.randomUUID(),
      });
      notify("Permintaan penarikan diajukan");
      setAmount("1");
      setAccountRef("");
      await refreshWallet();
      await refreshWithdrawals();
    } catch (requestError) {
      if (requestError instanceof ApiError && requestError.status === 409) {
        setError("Saldo reward tidak cukup");
      } else {
        setError(requestError instanceof Error ? requestError.message : "Permintaan penarikan gagal diajukan.");
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <>
      <PageTitle eyebrow="REWARD CHAVODA" title="Penarikan Reward" subtitle="Ajukan penarikan saldo reward terpisah." />
      <div className="withdrawal-balance-card">
        <span className="withdrawal-balance-icon"><Banknote size={20} /></span>
        <small>WITHDRAWABLE REWARD</small>
        <strong>{walletLoading ? "…" : `${formatNumber(balance)} PI`}</strong>
      </div>

      <form className="withdrawal-form" onSubmit={submitWithdrawal}>
        <label className="withdrawal-field" htmlFor="withdrawal-amount"><span>Jumlah</span><input id="withdrawal-amount" type="number" min="1" step="1" value={amount} onChange={(event) => setAmount(event.target.value)} /></label>
        <fieldset className="withdrawal-methods">
          <legend>Metode</legend>
          <label><input type="radio" checked={method === "pi_wallet"} onChange={() => setMethod("pi_wallet")} /> Pi Wallet</label>
          <label><input type="radio" checked={method === "bank_transfer"} onChange={() => setMethod("bank_transfer")} /> Bank Transfer</label>
        </fieldset>
        <label className="withdrawal-field" htmlFor="withdrawal-account"><span>{method === "pi_wallet" ? "UID atau alamat Pi Wallet" : "Nomor rekening"}</span><input id="withdrawal-account" value={accountRef} maxLength={120} onChange={(event) => setAccountRef(event.target.value)} placeholder="Masukkan referensi akun" /></label>
        {validAmount && parsedAmount > balance && <p className="withdrawal-error">Saldo reward tidak cukup.</p>}
        {error && <p className="withdrawal-error" role="alert" aria-live="polite">{error}</p>}
        <button className="withdrawal-submit" type="submit" disabled={!canSubmit}><Send size={16} />{submitting ? "Mengajukan..." : "Ajukan Penarikan"}</button>
      </form>

      <div className="section-row wallet-history-heading"><h2>Cara mendapatkan reward</h2></div>
      <section className="reward-rules-list">
        {rules.map((rule) => <article key={rule.id}><strong>+{rule.reward}</strong><span><b>{rule.title}</b><small>{rule.description}</small></span></article>)}
      </section>

      <div className="section-row wallet-history-heading"><h2>Riwayat Penarikan</h2></div>
      <section className="withdrawal-list">
        {withdrawals.length === 0 ? (
          <div className="empty-state"><span><Banknote size={23} /></span><strong>Belum ada penarikan</strong><small>Permintaan withdrawal akan muncul di sini.</small></div>
        ) : withdrawals.map((item) => (
          <article className="withdrawal-row" key={item.id}>
            <span><strong>{formatNumber(item.amount)} PI</strong><small>{item.method === "pi_wallet" ? "Pi Wallet" : "Bank Transfer"}</small></span>
            <span><b className={`withdrawal-status status-${item.status}`}>{item.status}</b><small>{formatDate(item.createdAt)}</small></span>
          </article>
        ))}
      </section>
    </>
  );
}
