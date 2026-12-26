"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Trophy, Wallet as WalletIcon } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { useAppServices } from "@/components/layout/AppShell";
import { PageTitle, SampleNote } from "@/components/ui/ChavodaUI";
import { formatNumber, formatPi } from "@/components/ui/format";
import { createPiPayment, getMyLedger, getPiStatus, verifyPiPayment, type ApiLedgerEntry } from "@/lib/api";
import LoadingSkeleton from "@/components/ui/LoadingSkeleton";
import EmptyState from "@/components/ui/EmptyState";
import ErrorState from "@/components/ui/ErrorState";

const dateFormatter = new Intl.DateTimeFormat("id-ID", {
  dateStyle: "medium",
  timeStyle: "short",
});

function transactionType(type: ApiLedgerEntry["type"]): { label: string; icon: string } {
  switch (type) {
    case "gift_credit": return { label: "Gift Credit", icon: "🎁" };
    case "reward": return { label: "Reward", icon: "⭐" };
    case "pi_asset": return { label: "Pi Asset", icon: "🔶" };
  }
}

function transactionSubtitle(metadata: ApiLedgerEntry["metadata"]): string | null {
  if (!metadata) return null;
  const keys = ["message", "counterparty", "counterpartyName", "counterpartyUid", "otherParty", "peerUid", "recipientName", "senderName", "recipientUid", "senderUid", "note"];
  for (const key of keys) {
    const value = metadata[key];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return null;
}

function transactionAmount(entry: ApiLedgerEntry): string {
  const sign = entry.direction === "credit" ? "+" : "−";
  if (entry.type === "pi_asset") return `${sign}${formatPi(String(entry.amount))} PI`;

  const numericAmount = typeof entry.amount === "number" ? entry.amount : Number(entry.amount);
  const amount = Number.isFinite(numericAmount) ? formatNumber(numericAmount) : String(entry.amount);
  const unit = entry.type === "gift_credit" ? " credit" : " reward";
  return `${sign}${amount}${unit}`;
}

function transactionDate(value: string | null): string {
  if (!value) return "Tanggal tidak tersedia";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Tanggal tidak tersedia" : dateFormatter.format(date);
}

export default function WalletPage() {
  const { wallet, walletLoading, refreshWallet, notify } = useAppServices();
  const { user } = useAuth();
  const [entries, setEntries] = useState<ApiLedgerEntry[]>([]);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);
  const [piEnabled, setPiEnabled] = useState(false);
  const [piAmount, setPiAmount] = useState("1.000000");
  const [piMemo, setPiMemo] = useState("Chavoda top up");
  const [piFormOpen, setPiFormOpen] = useState(false);
  const [piStatus, setPiStatus] = useState<"loading" | "enabled" | "disabled">("loading");
  const [piPayment, setPiPayment] = useState<{
    paymentId: string;
    status: string;
    amount: string;
    paymentUrl?: string;
    qrCodeUrl?: string;
    deepLink?: string;
    instruction?: string;
  } | null>(null);
  const [piPolling, setPiPolling] = useState(false);
  const [piPaymentError, setPiPaymentError] = useState<string | null>(null);
  const piPollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const piPollAttemptsRef = useRef(0);

  const stopPiPolling = useCallback(() => {
    if (piPollRef.current) clearInterval(piPollRef.current);
    piPollRef.current = null;
    piPollAttemptsRef.current = 0;
    setPiPolling(false);
  }, []);

  useEffect(() => () => {
    if (piPollRef.current) clearInterval(piPollRef.current);
  }, []);

  async function pollPiPayment(paymentId: string) {
    if (piPollRef.current) clearInterval(piPollRef.current);
    piPollAttemptsRef.current = 0;
    piPollRef.current = setInterval(() => {
      piPollAttemptsRef.current += 1;
      void verifyPiPayment(paymentId)
        .then(async (result) => {
          const successful = ["success", "succeeded", "completed", "complete", "paid"].includes(result.status.toLowerCase());
          if (!successful) return;
          stopPiPolling();
          await refreshWallet();
          setPiPayment((current) => current ? { ...current, status: result.status } : current);
          setRetryCount((count) => count + 1);
          setPiPaymentError(null);
          notify("Pi asset berhasil ditambahkan");
        })
        .catch(() => {
          setPiPaymentError("Verifikasi pembayaran belum tersedia. Polling akan terus dicoba.");
        });
      if (piPollAttemptsRef.current >= 60) {
        stopPiPolling();
        setPiPaymentError("Pembayaran belum terverifikasi dalam waktu 3 menit. Kamu dapat mencoba verify lagi.");
      }
    }, 3000);
  }

  useEffect(() => {
    void getPiStatus()
      .then((status) => {
        setPiEnabled(status.enabled);
        setPiStatus(status.enabled ? "enabled" : "disabled");
      })
      .catch(() => {
        setPiEnabled(false);
        setPiStatus("disabled");
      });
  }, []);

  async function handlePiTopUp() {
    if (!piEnabled) {
      notify("Segera hadir");
      return;
    }
    const amountPattern = /^\d+(?:\.\d{1,6})?$/;
    if (!amountPattern.test(piAmount.trim()) || /^0(?:\.0*)?$/.test(piAmount.trim())) {
      setPiPaymentError("Jumlah Pi harus berupa angka positif dengan maksimal 6 desimal.");
      return;
    }
    if (!piMemo.trim()) {
      setPiPaymentError("Memo pembayaran wajib diisi.");
      return;
    }
    try {
      const payment = await createPiPayment({ amount: piAmount, memo: piMemo, idempotencyKey: crypto.randomUUID() });
      setPiPayment(payment);
      setPiPaymentError(null);
      setPiPolling(true);
      notify("Pembayaran Pi dibuat. Selesaikan instruksi pembayaran.");
      void pollPiPayment(payment.paymentId);
    } catch (error) {
      notify(error instanceof Error ? error.message : "Top Up Pi belum dapat diproses");
    }
  }

  useEffect(() => {
    let active = true;
    void getMyLedger(20)
      .then((result) => {
        if (active) setEntries(result);
      })
      .catch(() => {
        if (active) setHistoryError("Riwayat transaksi belum dapat dimuat.");
      })
      .finally(() => {
        if (active) setHistoryLoading(false);
      });

    return () => { active = false; };
  }, [user?.uid, retryCount]);

  const retryHistory = useCallback(() => {
    setHistoryError(null);
    setHistoryLoading(true);
    setRetryCount((count) => count + 1);
  }, []);

  return (
    <>
      <PageTitle eyebrow="DOMPET CHAVODA" title="Wallet" subtitle="Tiga catatan saldo dengan fungsi berbeda." />
      <div className="wallet-balance-card">
        <span className="wallet-balance-icon"><WalletIcon size={22} /></span>
        <small>GIFT CREDIT</small>
        <strong>{walletLoading ? "…" : formatNumber(wallet?.giftCredit)}</strong>
        <span>Untuk mengirim gift di Chavoda</span>
      </div>
      <div className="wallet-detail-card">
        <span className="wallet-mini-icon pi-mini">π</span>
        <span><small>Pi Asset</small><strong>{walletLoading ? "…" : formatPi(wallet?.piAsset)} PI</strong></span>
        <span className="record-tag">Aset</span>
      </div>
      <div className="wallet-detail-card">
        <span className="wallet-mini-icon reward-mini"><Trophy size={17} /></span>
        <span><small>Withdrawable Reward</small><strong>{walletLoading ? "…" : `${formatNumber(wallet?.withdrawableReward)} PI`}</strong></span>
        <span className="record-tag">Reward</span>
      </div>
      {piFormOpen ? (
        <div className="pi-topup-form">
          <small>Pi Sandbox {piStatus === "enabled" ? "Aktif" : piStatus === "disabled" ? "Belum aktif" : "Memuat status..."}</small>
          <label htmlFor="pi-topup-amount"><span>Jumlah Pi</span><input id="pi-topup-amount" value={piAmount} onChange={(event) => setPiAmount(event.target.value)} /></label>
          <label htmlFor="pi-topup-memo"><span>Memo</span><input id="pi-topup-memo" value={piMemo} maxLength={200} onChange={(event) => setPiMemo(event.target.value)} /></label>
          <button type="button" className="primary-button" disabled={!piEnabled || piPolling} onClick={() => void handlePiTopUp()}>{piPolling ? "Memverifikasi..." : "Lanjutkan Top Up"}</button>
          {piPayment && (
            <div className="pi-payment-instructions" role="status" aria-live="polite">
              <strong>Instruksi Pembayaran Pi</strong>
              <small>Status: {piPayment.status}</small>
              {piPayment.instruction && <p>{piPayment.instruction}</p>}
              {piPayment.qrCodeUrl && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={piPayment.qrCodeUrl} alt="QR pembayaran Pi" />
              )}
              {piPayment.deepLink && <a href={piPayment.deepLink} target="_blank" rel="noreferrer">Buka melalui aplikasi Pi</a>}
              {piPayment.paymentUrl && <a href={piPayment.paymentUrl} target="_blank" rel="noreferrer">Buka URL pembayaran Pi</a>}
              {piPolling && <small>Memeriksa status pembayaran setiap 3 detik...</small>}
              {piPaymentError && <p className="gift-form-error" role="alert">{piPaymentError}</p>}
            </div>
          )}
        </div>
      ) : (
        <button className="wallet-soon-button" type="button" disabled={piStatus !== "enabled"} onClick={() => piEnabled ? setPiFormOpen(true) : notify("Segera hadir")}>Top Up Pi · {piStatus === "enabled" ? "Aktif" : piStatus === "loading" ? "Memuat..." : "Segera hadir"}</button>
      )}
      <SampleNote>Saldo diperoleh dari wallet API. Aset Pi, gift credit, dan reward tetap dicatat terpisah.</SampleNote>

      <div className="section-row wallet-history-heading"><h2>Riwayat Transaksi</h2></div>
      <section className="transaction-list" aria-label="Riwayat transaksi">
        {historyLoading ? (
          <LoadingSkeleton count={5} />
        ) : historyError ? (
          <ErrorState message={historyError} onRetry={retryHistory} />
        ) : entries.length === 0 ? (
          <EmptyState icon={<WalletIcon size={23} />} title="Belum ada transaksi" description="Aktivitas wallet akan muncul di sini." />
        ) : (
          entries.map((entry) => {
            const type = transactionType(entry.type);
            const subtitle = transactionSubtitle(entry.metadata);
            return (
              <article className="transaction-item" key={entry.id}>
                <span className={`transaction-icon transaction-${entry.type}`} aria-hidden="true">{type.icon}</span>
                <span className="transaction-copy">
                  <strong>{type.label}</strong>
                  <small>{transactionDate(entry.createdAt)}</small>
                  {subtitle && <small className="transaction-subtitle">{subtitle}</small>}
                </span>
                <strong className={`transaction-amount ${entry.direction === "credit" ? "amount-credit" : "amount-debit"}`}>
                  {transactionAmount(entry)}
                </strong>
              </article>
            );
          })
        )}
      </section>
    </>
  );
}
