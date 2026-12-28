"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Send, Trophy } from "lucide-react";
import { ApiError, getFriends, getGiftCatalog, type ApiWallet, sendGift, type FriendProfile, type GiftCatalogItem, type GiftId } from "@/lib/api";
import { useAppServices } from "@/components/layout/AppShell";
import { PageTitle, SampleNote, SectionHeading } from "@/components/ui/ChavodaUI";
import { formatNumber } from "@/components/ui/format";

const giftPresentation: Record<GiftId, { emoji: string; color: string }> = {
  love: { emoji: "💗", color: "gift-rose" },
  flower: { emoji: "🌹", color: "gift-pink" },
  crown: { emoji: "👑", color: "gift-gold" },
  star: { emoji: "⭐", color: "gift-sky" },
  diamond: { emoji: "💎", color: "gift-blue" },
  rocket: { emoji: "🚀", color: "gift-violet" },
};

type DisplayGift = GiftCatalogItem & { emoji: string; color: string };

export default function GiftPage() {
  const { notify, wallet: appWallet, walletLoading, refreshWallet } = useAppServices();
  const [refreshedWallet, setRefreshedWallet] = useState<ApiWallet | null | undefined>(undefined);
  const [gifts, setGifts] = useState<DisplayGift[]>([]);
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [selectedGift, setSelectedGift] = useState<DisplayGift | null>(null);
  const [receiverId, setReceiverId] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [friends, setFriends] = useState<FriendProfile[]>([]);

  useEffect(() => {
    void getGiftCatalog()
      .then((catalog) => setGifts(catalog.map((gift) => ({ ...gift, ...giftPresentation[gift.id] }))))
      .catch(() => setCatalogError("Katalog gift belum dapat dimuat."))
      .finally(() => setCatalogLoading(false));
    void getFriends()
      .then((result) => setFriends(result.friends))
      .catch(() => setFriends([]));
  }, []);

  const wallet = refreshedWallet === undefined ? appWallet : refreshedWallet;
  const parsedQuantity = Number(quantity);
  const validQuantity = Number.isSafeInteger(parsedQuantity) && parsedQuantity > 0 && parsedQuantity <= 99;
  const total = selectedGift && validQuantity ? selectedGift.priceCredit * parsedQuantity : 0;
  const giftCredit = wallet?.giftCredit ?? 0;
  const canSend = Boolean(selectedGift && receiverId.trim() && validQuantity && !walletLoading && !sending && total <= giftCredit);

  async function handleSendGift(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedGift || !canSend) return;

    setSending(true);
    setError(null);
    try {
      await sendGift({
        receiverId: receiverId.trim(),
        giftId: selectedGift.id,
        quantity: parsedQuantity,
        message: message.trim() || undefined,
        idempotencyKey: crypto.randomUUID(),
      });

      notify("Gift terkirim");
      setSelectedGift(null);
      setReceiverId("");
      setQuantity("1");
      setMessage("");
      try {
        setRefreshedWallet(await refreshWallet());
      } catch {
        setRefreshedWallet(null);
      }
    } catch (sendError) {
      if (sendError instanceof ApiError && sendError.status === 409) {
        setError("Saldo gift credit tidak cukup");
      } else if (sendError instanceof ApiError && sendError.status === 403) {
        setError("Tidak bisa kirim ke diri sendiri");
      } else if (sendError instanceof ApiError && sendError.status === 404) {
        setError("Penerima tidak ditemukan");
      } else {
        setError(sendError instanceof Error ? sendError.message : "Gift belum dapat dikirim. Coba lagi.");
      }
    } finally {
      setSending(false);
    }
  }

  return (
    <>
      <PageTitle eyebrow="APRESIASI UNTUKMU" title="Reward & gift" subtitle="Kirim apresiasi, rayakan momen bersama." />
      <div className="reward-hero">
        <span className="reward-glow" /><span className="reward-trophy">🏆</span>
        <span className="reward-hero-copy"><small>REWARD TERSEDIA</small><strong>{walletLoading ? "…" : formatNumber(wallet?.withdrawableReward)} <em>PI</em></strong><span>Saldo reward terpisah dari gift credit.</span></span>
      </div>
      <div className="gift-credit-strip"><span className="coin-mark">P</span><span><small>Gift Credit tersedia</small><strong>{walletLoading ? "…" : formatNumber(giftCredit)}</strong></span></div>
      <SectionHeading title="Pilih gift" action={`${gifts.length} gift`} />
      {catalogLoading ? <div className="transaction-state">Memuat katalog gift...</div> : catalogError ? <p className="gift-form-error" role="alert">{catalogError}</p> : gifts.length === 0 ? <p className="gift-form-error">Katalog gift belum tersedia.</p> : (
        <div className="gift-grid">
          {gifts.map((gift) => <button key={gift.id} type="button" className={`gift-item ${selectedGift?.id === gift.id ? "gift-item-selected" : ""}`} aria-pressed={selectedGift?.id === gift.id} onClick={() => { setSelectedGift(gift); setError(null); }}><span className={`gift-art ${gift.color}`}>{gift.emoji}</span><strong>{gift.name}</strong><small>{formatNumber(gift.priceCredit)} credit</small></button>)}
        </div>
      )}

      {selectedGift && (
        <form className="gift-send-form" onSubmit={handleSendGift}>
          <div className="gift-form-heading"><span className={`gift-form-emoji ${selectedGift.color}`}>{selectedGift.emoji}</span><span><strong>Kirim {selectedGift.name}</strong><small>{formatNumber(selectedGift.priceCredit)} credit per gift</small></span></div>
          <label className="gift-field" htmlFor="gift-receiver"><span>UID penerima</span><input id="gift-receiver" required value={receiverId} onChange={(event) => setReceiverId(event.target.value)} placeholder="Masukkan Firebase UID" autoComplete="off" /></label>
          {friends.length > 0 && (
            <label className="gift-field" htmlFor="gift-friend">
              <span>Pilih teman</span>
              <select id="gift-friend" value={friends.some((friend) => friend.uid === receiverId) ? receiverId : ""} onChange={(event) => setReceiverId(event.target.value)}>
                <option value="">Pilih dari daftar teman</option>
                {friends.map((friend) => <option key={friend.uid} value={friend.uid}>{friend.displayName}</option>)}
              </select>
            </label>
          )}
          <div className="gift-form-row">
            <label className="gift-field" htmlFor="gift-quantity"><span>Jumlah</span><input id="gift-quantity" type="number" min="1" max="99" step="1" value={quantity} onChange={(event) => setQuantity(event.target.value)} /></label>
            <div className="gift-total"><small>Total</small><strong>{formatNumber(total)} <span>credit</span></strong></div>
          </div>
          <label className="gift-field" htmlFor="gift-message"><span>Pesan <small>(opsional)</small></span><textarea id="gift-message" maxLength={200} value={message} onChange={(event) => setMessage(event.target.value)} placeholder="Tulis pesan singkat" rows={2} /></label>
          {error && <p className="gift-form-error" role="alert" aria-live="polite">{error}</p>}
          {total > giftCredit && <p className="gift-balance-warning">Saldo gift credit tidak cukup untuk jumlah ini.</p>}
          <button className="gift-send-button" type="submit" disabled={!canSend}><Send size={16} />{sending ? "Mengirim..." : "Kirim Gift"}</button>
        </form>
      )}

      <SampleNote>Katalog dan pengiriman gift menggunakan saldo Gift Credit. Transaksi dicatat melalui backend secara atomik.</SampleNote>
      <div className="section-row wallet-history-heading"><h2>Reward kamu</h2></div>
      <div className="wallet-detail-card"><span className="wallet-mini-icon reward-mini"><Trophy size={17} /></span><span><small>Withdrawable Reward</small><strong>{walletLoading ? "…" : `${formatNumber(wallet?.withdrawableReward)} PI`}</strong></span><span className="record-tag">Reward</span></div>
    </>
  );
}
