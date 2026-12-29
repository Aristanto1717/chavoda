"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useParams, useRouter } from "next/navigation";
import { ArrowLeft, Send } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { getThreadMessages, sendChatMessage, type ChatMessage } from "@/lib/api";
import LoadingSkeleton from "@/components/ui/LoadingSkeleton";
import EmptyState from "@/components/ui/EmptyState";
import ErrorState from "@/components/ui/ErrorState";
import { db } from "@/lib/firebase";
import { collection, doc, getDoc, limit, onSnapshot, orderBy, query } from "firebase/firestore";
import { isChatParticipant, mapChatMessages } from "@/lib/chatRealtime";

export default function ChatThreadPage() {
  const params = useParams<{ threadId: string }>();
  const router = useRouter();
  const { user } = useAuth();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);

  const refreshMessages = useCallback(async () => {
    try {
      const page = await getThreadMessages(params.threadId);
      setMessages(page.messages);
      setNextCursor(page.nextCursor);
      setError(null);
    } catch {
      setError("Pesan belum dapat dimuat.");
    } finally {
      setLoading(false);
    }
  }, [params.threadId]);

  useEffect(() => {
    if (!db || !user) return;

    let timer: ReturnType<typeof setInterval> | null = null;
    let unsubscribeListener: (() => void) | null = null;
    let active = true;

    const stopPolling = () => {
      if (timer) {
        clearInterval(timer);
        timer = null;
      }
    };

    const startPolling = () => {
      stopPolling();
      if (document.visibilityState === "visible") {
        void refreshMessages();
        timer = setInterval(() => {
          if (document.visibilityState === "visible") void refreshMessages();
        }, 3000);
      }
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") startPolling();
      else stopPolling();
    };

    document.addEventListener("visibilitychange", onVisibilityChange);

    void (async () => {
      try {
        await refreshMessages();
        if (!active) return;

        const threadSnapshot = await getDoc(doc(db, "chat_threads", params.threadId));
        if (!threadSnapshot.exists()) {
          setError("Percakapan tidak ditemukan.");
          setLoading(false);
          startPolling();
          return;
        }
        if (!isChatParticipant(threadSnapshot.data().participants, user.uid)) {
          setError("Kamu bukan peserta percakapan ini.");
          setLoading(false);
          return;
        }

        const messagesQuery = query(
          collection(db, "chat_threads", params.threadId, "messages"),
          orderBy("createdAt", "desc"),
          limit(50)
        );
        unsubscribeListener = onSnapshot(messagesQuery, (snapshot) => {
          if (!active) return;
          if (snapshot.metadata.fromCache) {
            startPolling();
            return;
          }
          stopPolling();
          setMessages(mapChatMessages(snapshot.docs));
          setLoading(false);
          setError(null);
        }, () => {
          if (!active) return;
          setError("Koneksi realtime terputus. Menggunakan polling.");
          startPolling();
        });
      } catch {
        if (!active) return;
        setError("Pesan belum dapat dimuat.");
        setLoading(false);
        startPolling();
      }
    })();

    return () => {
      active = false;
      stopPolling();
      if (unsubscribeListener) unsubscribeListener();
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [params.threadId, refreshMessages, user]);

  if (!db || !user) {
    return (
      <div className="chat-thread-page">
        <ErrorState
          message="Sesi pengguna belum siap."
          onRetry={() => void refreshMessages()}
        />
      </div>
    );
  }

  async function handleSend(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!text.trim() || sending) return;
    setSending(true);
    try {
      await sendChatMessage(params.threadId, text.trim());
      setText("");
      setError(null);
      await refreshMessages();
    } catch (sendError) {
      setError(sendError instanceof Error ? sendError.message : "Pesan belum dapat dikirim.");
    } finally {
      setSending(false);
    }
  }

  async function loadOlderMessages() {
    if (!nextCursor || loadingOlder) return;
    setLoadingOlder(true);
    try {
      const page = await getThreadMessages(params.threadId, nextCursor);
      setMessages((current) => [...page.messages, ...current]);
      setNextCursor(page.nextCursor);
    } catch {
      setError("Pesan lama belum dapat dimuat.");
    } finally {
      setLoadingOlder(false);
    }
  }

  return (
    <div className="chat-thread-page">
      <button className="back-link" type="button" aria-label="Kembali ke daftar chat" onClick={() => router.push("/chat")}><ArrowLeft size={17} /> Kembali</button>
      <h1>Percakapan</h1>
      <div className="chat-message-list" aria-live="polite">
        {nextCursor && (
          <button type="button" className="room-leave-button" disabled={loadingOlder} onClick={() => void loadOlderMessages()}>
            {loadingOlder ? "Memuat..." : "Muat pesan lama"}
          </button>
        )}
        {loading ? <LoadingSkeleton variant="list" count={4} /> : error ? <ErrorState message={error} onRetry={() => void refreshMessages()} /> : messages.length === 0 ? <EmptyState title="Mulai percakapan" description="Kirim pesan pertama di percakapan ini." /> : messages.map((message) => (
          <div key={message.id} className={`chat-message ${message.senderId === user?.uid ? "chat-message-own" : ""}`}><span>{message.text}</span></div>
        ))}
      </div>
      <form className="chat-composer" onSubmit={handleSend}><label htmlFor="chat-message" className="sr-only">Pesan</label><input id="chat-message" value={text} maxLength={1000} onChange={(event) => setText(event.target.value)} placeholder="Tulis pesan" /><button type="submit" disabled={!text.trim() || sending} aria-label="Kirim pesan"><Send size={16} /></button></form>
    </div>
  );
}
