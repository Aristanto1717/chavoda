"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useParams, useRouter } from "next/navigation";
import { ArrowLeft, Send } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { getThreadMessages, sendChatMessage, type ChatMessage } from "@/lib/api";
import LoadingSkeleton from "@/components/ui/LoadingSkeleton";
import EmptyState from "@/components/ui/EmptyState";
import ErrorState from "@/components/ui/ErrorState";

export default function ChatThreadPage() {
  const params = useParams<{ threadId: string }>();
  const router = useRouter();
  const { user } = useAuth();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refreshMessages = useCallback(async () => {
    try {
      setMessages(await getThreadMessages(params.threadId));
      setError(null);
    } catch {
      setError("Pesan belum dapat dimuat.");
    } finally {
      setLoading(false);
    }
  }, [params.threadId]);

  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | null = null;

    const startPolling = () => {
      if (timer) clearInterval(timer);
      if (document.visibilityState === "visible") {
        void refreshMessages();
        timer = setInterval(() => {
          if (document.visibilityState === "visible") void refreshMessages();
        }, 3000);
      }
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") startPolling();
      else if (timer) { clearInterval(timer); timer = null; }
    };

    startPolling();
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      if (timer) clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [refreshMessages]);

  async function handleSend(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!text.trim() || sending) return;
    setSending(true);
    try {
      await sendChatMessage(params.threadId, text.trim());
      setText("");
      await refreshMessages();
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="chat-thread-page">
      <button className="back-link" type="button" aria-label="Kembali ke daftar chat" onClick={() => router.push("/chat")}><ArrowLeft size={17} /> Kembali</button>
      <h1>Percakapan</h1>
      <div className="chat-message-list" aria-live="polite">
        {loading ? <LoadingSkeleton variant="list" count={4} /> : error ? <ErrorState message={error} onRetry={() => void refreshMessages()} /> : messages.length === 0 ? <EmptyState title="Mulai percakapan" description="Kirim pesan pertama di percakapan ini." /> : messages.map((message) => (
          <div key={message.id} className={`chat-message ${message.senderId === user?.uid ? "chat-message-own" : ""}`}><span>{message.text}</span></div>
        ))}
      </div>
      <form className="chat-composer" onSubmit={handleSend}><label htmlFor="chat-message" className="sr-only">Pesan</label><input id="chat-message" value={text} maxLength={1000} onChange={(event) => setText(event.target.value)} placeholder="Tulis pesan" /><button type="submit" disabled={!text.trim() || sending} aria-label="Kirim pesan"><Send size={16} /></button></form>
    </div>
  );
}
