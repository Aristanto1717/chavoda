"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { MessageCircle, Send } from "lucide-react";
import { getPartyRoomMessages, sendPartyRoomMessage, type PartyRoomMessage } from "@/lib/api";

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
  return message.userName.trim().slice(0, 1).toUpperCase() || "?";
}

export default function RoomChat({ roomId, isMember, isLive, currentUid, onOpenGifts }: RoomChatProps) {
  const [messages, setMessages] = useState<PartyRoomMessage[]>([]);
  const [text, setText] = useState("");
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const bottomRef = useRef<HTMLDivElement>(null);

  const refreshMessages = useCallback(async () => {
    const response = await getPartyRoomMessages(roomId);
    setMessages(response);
    setError("");
  }, [roomId]);

  useEffect(() => {
    if (!isMember) return;
    let active = true;
    const refresh = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const response = await getPartyRoomMessages(roomId);
        if (active) {
          setMessages(response);
          setError("");
        }
      } catch (refreshError) {
        if (active) setError(refreshError instanceof Error ? refreshError.message : "Chat belum dapat dimuat.");
      } finally {
        if (active) setLoading(false);
      }
    };
    const timer = window.setInterval(() => void refresh(), 3000);
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    void refresh();
    return () => {
      active = false;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [isMember, roomId]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ block: "end" });
  }, [messages]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const message = text.trim();
    if (!message || sending || !isMember || !isLive) return;
    setSending(true);
    setError("");
    try {
      await sendPartyRoomMessage(roomId, message);
      setText("");
      await refreshMessages();
    } catch (sendError) {
      setError(sendError instanceof Error ? sendError.message : "Pesan belum dapat dikirim.");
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
            {loading ? (
              <div className="room-ui-chat-state">Memuat chat...</div>
            ) : messages.length === 0 ? (
              <div className="room-ui-chat-state">Belum ada pesan. Mulai percakapan room.</div>
            ) : messages.map((message) => (
              <article
                className={`room-ui-message ${message.uid === currentUid ? "room-ui-message-own" : ""}`}
                key={message.id}
              >
                <span className="room-ui-message-avatar">{messageInitial(message)}</span>
                <div className="room-ui-message-body">
                  <div className="room-ui-message-meta">
                    <strong>{message.uid === currentUid ? "Kamu" : message.userName}</strong>
                    <time>{messageTime(message.createdAt)}</time>
                  </div>
                  <p>{message.text}</p>
                </div>
              </article>
            ))}
            <div ref={bottomRef} />
          </div>
          {error && <p className="room-ui-chat-error" role="status">{error}</p>}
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
            <button type="submit" disabled={!text.trim() || sending || !isLive} aria-label="Kirim pesan">
              <Send size={17} />
            </button>
          </form>
        </>
      )}
    </section>
  );
}
