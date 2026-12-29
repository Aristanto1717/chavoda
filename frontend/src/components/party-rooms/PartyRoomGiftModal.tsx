"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Gift, X } from "lucide-react";
import { useAppServices } from "@/components/layout/AppShell";
import { getGiftCatalog, sendGift, type GiftCatalogItem, type GiftId } from "@/lib/api";

export interface PartyRoomGiftRecipient {
  uid: string;
  name: string;
}

interface PartyRoomGiftModalProps {
  recipients: PartyRoomGiftRecipient[];
  currentUid?: string;
  fixedRecipient?: PartyRoomGiftRecipient | null;
  onClose: () => void;
}

function createIdempotencyKey(): string {
  return window.crypto.randomUUID();
}

export default function PartyRoomGiftModal({
  recipients,
  currentUid,
  fixedRecipient,
  onClose
}: PartyRoomGiftModalProps) {
  const { notify, wallet, walletLoading, refreshWallet } = useAppServices();
  const selectableRecipients = useMemo(
    () => recipients.filter((recipient) => recipient.uid !== currentUid),
    [currentUid, recipients]
  );
  const [catalog, setCatalog] = useState<GiftCatalogItem[]>([]);
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [catalogError, setCatalogError] = useState("");
  const [recipientUid, setRecipientUid] = useState(fixedRecipient?.uid ?? selectableRecipients[0]?.uid ?? "");
  const [giftId, setGiftId] = useState<GiftId | "">("");
  const [quantity, setQuantity] = useState(1);
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);
  const idempotencyKeyRef = useRef("");

  const selectedRecipient = fixedRecipient ?? selectableRecipients.find((recipient) => recipient.uid === recipientUid);
  const selectedGift = catalog.find((gift) => gift.id === giftId);
  const total = (selectedGift?.priceCredit ?? 0) * quantity;

  useEffect(() => {
    let active = true;
    void getGiftCatalog()
      .then((items) => {
        if (active) {
          setCatalog(items);
          if (items.length > 0) setGiftId(items[0].id);
        }
      })
      .catch((error: unknown) => {
        if (active) {
          const errorMessage = error instanceof Error ? error.message : "Katalog gift belum dapat dimuat.";
          setCatalogError(errorMessage);
          notify(errorMessage);
        }
      })
      .finally(() => { if (active) setCatalogLoading(false); });
    return () => { active = false; };
  }, [notify]);

  useEffect(() => {
    if (!wallet && !walletLoading) {
      void refreshWallet().catch((error: unknown) =>
        notify(error instanceof Error ? error.message : "Saldo gift belum dapat dimuat.")
      );
    }
  }, [notify, refreshWallet, wallet, walletLoading]);

  useEffect(() => {
    idempotencyKeyRef.current = "";
  }, [recipientUid, giftId, quantity, message]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedRecipient || !selectedGift || !wallet || sending || total > wallet.giftCredit) return;
    setSending(true);
    try {
      if (!idempotencyKeyRef.current) idempotencyKeyRef.current = createIdempotencyKey();
      await sendGift({
        receiverId: selectedRecipient.uid,
        giftId: selectedGift.id,
        quantity,
        ...(message.trim() ? { message: message.trim() } : {}),
        idempotencyKey: idempotencyKeyRef.current
      });
      notify(`Gift ${selectedGift.name} terkirim ke ${selectedRecipient.name}`);
      try {
        await refreshWallet();
      } catch {
        notify("Gift terkirim, tetapi saldo belum berhasil diperbarui.");
      }
      onClose();
    } catch (error) {
      notify(error instanceof Error ? error.message : "Gift belum dapat dikirim");
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="room-ui-profile-backdrop" role="presentation" onClick={onClose}>
      <section
        className="room-ui-profile-dialog room-ui-gift-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="room-ui-gift-title"
        onClick={(event) => event.stopPropagation()}
      >
        <button type="button" className="room-ui-sheet-close" aria-label="Tutup gift" onClick={onClose}><X size={16} /></button>
        <h2 id="room-ui-gift-title"><Gift size={18} /> Kirim Gift</h2>
        <p>Gift memakai Gift Credit. Pi asset dan withdrawable rewards tetap terpisah.</p>
        <form className="room-ui-gift-form" onSubmit={(event) => void handleSubmit(event)}>
          {fixedRecipient ? (
            <label>Penerima
              <span className="room-ui-gift-recipient">{fixedRecipient.name}</span>
            </label>
          ) : (
            <label htmlFor="party-room-gift-recipient">Penerima
              <select
                id="party-room-gift-recipient"
                value={recipientUid}
                disabled={sending || selectableRecipients.length === 0}
                onChange={(event) => setRecipientUid(event.target.value)}
              >
                {selectableRecipients.map((recipient) => (
                  <option value={recipient.uid} key={recipient.uid}>{recipient.name}</option>
                ))}
              </select>
            </label>
          )}
          {catalogError ? (
            <p className="room-ui-gift-error" role="status">{catalogError}</p>
          ) : (
            <label htmlFor="party-room-gift-item">Gift
              <select
                id="party-room-gift-item"
                value={giftId}
                disabled={catalogLoading || sending || catalog.length === 0}
                onChange={(event) => {
                  const selected = catalog.find((gift) => gift.id === event.target.value);
                  if (selected) setGiftId(selected.id);
                }}
              >
                {catalog.map((gift) => (
                  <option value={gift.id} key={gift.id}>{gift.name} · {gift.priceCredit} credit</option>
                ))}
              </select>
            </label>
          )}
          <label htmlFor="party-room-gift-quantity">Jumlah
            <input
              id="party-room-gift-quantity"
              type="number"
              min={1}
              max={99}
              step={1}
              value={quantity}
              disabled={sending}
              onChange={(event) => setQuantity(Math.max(1, Math.min(99, Number(event.target.value) || 1)))}
            />
          </label>
          <label htmlFor="party-room-gift-message">Pesan (opsional)
            <input
              id="party-room-gift-message"
              maxLength={240}
              value={message}
              disabled={sending}
              onChange={(event) => setMessage(event.target.value)}
              placeholder="Tambahkan pesan"
            />
          </label>
          <div className="room-ui-gift-total">
            <span>Saldo Gift Credit</span><strong>{walletLoading ? "Memuat..." : (wallet?.giftCredit ?? 0).toLocaleString("id-ID")}</strong>
            <span>Total</span><strong>{total.toLocaleString("id-ID")}</strong>
          </div>
          {wallet && total > wallet.giftCredit && <p className="room-ui-gift-error" role="status">Saldo Gift Credit tidak mencukupi.</p>}
          {!fixedRecipient && selectableRecipients.length === 0 && <p className="room-ui-gift-error">Tidak ada peserta lain di room untuk menerima gift.</p>}
          <div className="room-ui-gift-buttons">
            <button type="button" disabled={sending} onClick={onClose}>Batal</button>
            <button
              type="submit"
              disabled={
                sending || catalogLoading || !selectedRecipient || !selectedGift
                || !wallet || walletLoading || total > (wallet?.giftCredit ?? 0)
              }
            >{sending ? "Mengirim..." : "Kirim Gift"}</button>
          </div>
        </form>
      </section>
    </div>
  );
}
