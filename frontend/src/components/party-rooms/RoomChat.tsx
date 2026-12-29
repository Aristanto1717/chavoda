"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { Gift, MessageCircle, Send, SmilePlus } from "lucide-react";
import { getPartyRoomMessages, sendPartyRoomMessage, type PartyRoomMessage } from "@/lib/api";
import { useAppServices } from "@/components/layout/AppShell";

interface RoomChatProps {
  roomId: string;
  isMember: boolean;
  isLive: boolean;
  currentUid?: string;
  onOpenGifts: () => void;
}

function messageTime(value: unknown): string {
  if (typeof value !== "string") return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("id-ID", { hour: "2-digit", minute: "2-digit" }).format(date);
}

function messageInitial(message: PartyRoomMessage): string {
  return message.senderName.trim().slice(0, 1).toUpperCase() || "?";
}

export default function RoomChat({ roomId, isMember, isLive, currentUid, onOpenGifts }: RoomChatProps) {
  const { notify } = useAppServices();
  const [messages, setMessages] = useState<PartyRoomMessage[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [error, setError] = useState("");
  const [reactionsOpen, setReactionsOpen] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);
  const skipNextAutoScrollRef = useRef(false);

  useEffect(() => {
    if (!isMember) return;
    let active = true;
    let timer: number | null = null;
    let hasLoaded = false;
    let refreshing = false;
    const refresh = async () => {
      if (refreshing) return;
      refreshing = true;
      try {
        const response = await getPartyRoomMessages(roomId);
        if (active) {
          setMessages((current) => mergeMessages(current, response.messages));
          if (!hasLoaded) setNextCursor(response.nextCursor);
          hasLoaded = true;
          setError("");
        }
      } catch (refreshError) {
        if (active) setError(refreshError instanceof Error ? refreshError.message : "Chat belum dapat dimuat.");
      } finally {
        if (active) setLoading(false);
        refreshing = false;
      }
    };
    const startPolling = () => {
      if (timer !== null || document.visibilityState !== "visible") return;
      void refresh();
      timer = window.setInterval(() => void refresh(), 3000);
    };
    const stopPolling = () => {
      if (timer === null) return;
      window.clearInterval(timer);
      timer = null;
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") startPolling();
      else stopPolling();
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    startPolling();
    return () => {
      active = false;
      stopPolling();
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [isMember, roomId]);

  useEffect(() => {
    if (skipNextAutoScrollRef.current) {
      skipNextAutoScrollRef.current = false;
      return;
    }
    bottomRef.current?.scrollIntoView({ block: "end" });
  }, [messages]);

  async function loadOlderMessages() {
    if (!nextCursor || loadingOlder) return;
    setLoadingOlder(true);
    try {
      const response = await getPartyRoomMessages(roomId, nextCursor);
      skipNextAutoScrollRef.current = true;
      setMessages((current) => mergeMessages(current, response.messages));
      setNextCursor(response.nextCursor);
    } catch (loadError) {
      const message = loadError instanceof Error ? loadError.message : "Pesan lama belum dapat dimuat.";
      setError(message);
      notify(message);
    } finally {
      setLoadingOlder(false);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const message = text.trim();
    if (!message || sending || !isMember || !isLive) return;
    setSending(true);
    setError("");
    try {
      const sent = await sendPartyRoomMessage(roomId, message);
      setMessages((current) => mergeMessages(current, [sent]));
      setText("");
      notify("Pesan terkirim");
    } catch (sendError) {
      const message = sendError instanceof Error ? sendError.message : "Pesan belum dapat dikirim.";
      setError(message);
      notify(message);
    } finally {
      setSending(false);
    }
  }

  return (
    <section className="room-ui-chat" aria-labelledby="room-ui-chat-title">
      <div className="room-ui-chat-tabs">
        <h2 id="room-ui-chat-title"><MessageCircle size={15} /> Chat Room</h2>
        <button type="button" onClick={onOpenGifts}>Hadiah</button>
        <button
          type="button"
          onClick={() => document.getElementById("room-ui-announcement")?.scrollIntoView({ behavior: "smooth" })}
        >Pengumuman</button>
      </div>
      {!isMember ? (
        <div className="room-ui-chat-state">Gabung room untuk melihat dan mengirim pesan.</div>
      ) : (
        <>
          <div className="room-ui-chat-messages" aria-live="polite">
            {nextCursor && (
              <button type="button" disabled={loadingOlder} onClick={() => void loadOlderMessages()}>
                {loadingOlder ? "Memuat..." : "Muat pesan sebelumnya"}
              </button>
            )}
            {loading ? (
              <div className="room-ui-chat-state">Memuat chat...</div>
            ) : messages.length === 0 ? (
              <div className="room-ui-chat-state">Belum ada pesan. Mulai percakapan room.</div>
            ) : messages.map((message) => (
              <article
                className={`room-ui-message ${message.senderId === currentUid ? "room-ui-message-own" : ""}`}
                key={message.id}
              >
                <span className="room-ui-message-avatar">{messageInitial(message)}</span>
                <div className="room-ui-message-body">
                  <div className="room-ui-message-meta">
                    <strong>{message.senderId === currentUid ? "Kamu" : message.senderName}</strong>
                    <time>{messageTime(message.createdAt)}</time>
                  </div>
                  <p>{message.text}</p>
                </div>
              </article>
            ))}
            <div ref={bottomRef} />
          </div>
          {error && <p className="room-ui-chat-error" role="status">{error}</p>}
          {reactionsOpen && <div className="room-ui-reaction-picker" aria-label="Pilih reaksi">
            {["❤️", "😂", "👏", "🔥", "🎉", "😊"].map((reaction) => (
              <button key={reaction} type="button" aria-label={`Tambahkan ${reaction}`} onClick={() => {
                setText((current) => `${current}${reaction}`.slice(0, 500));
                setReactionsOpen(false);
              }}>{reaction}</button>
            ))}
          </div>}
          <form className="room-ui-chat-form" onSubmit={handleSubmit}>
            <label className="sr-only" htmlFor="party-room-message">Ketik pesan room</label>
            <input
              id="party-room-message"
              value={text}
              maxLength={500}
              disabled={!isLive || sending}
              onChange={(event) => setText(event.target.value)}
              placeholder={isLive ? "Ketik pesan..." : "Room sudah ditutup"}
            />
            <button type="button" disabled={!isLive || sending} aria-label="Pilih reaksi" onClick={() => setReactionsOpen((open) => !open)}>
              <SmilePlus size={17} />
            </button>
            <button type="button" disabled={!isLive || sending} aria-label="Buka hadiah" onClick={onOpenGifts}>
              <Gift size={16} />
            </button>
            <button type="submit" disabled={!text.trim() || sending || !isLive} aria-label="Kirim pesan">
              <Send size={17} />
            </button>
          </form>
        </>
      )}
    </section>
  );
}

function mergeMessages(current: PartyRoomMessage[], incoming: PartyRoomMessage[]): PartyRoomMessage[] {
  const messages = new Map(current.map((message) => [message.id, message]));
  for (const message of incoming) messages.set(message.id, message);
  return [...messages.values()].sort((left, right) => {
    const leftTime = typeof left.createdAt === "string" ? Date.parse(left.createdAt) : 0;
    const rightTime = typeof right.createdAt === "string" ? Date.parse(right.createdAt) : 0;
    return leftTime - rightTime;
  });
}
