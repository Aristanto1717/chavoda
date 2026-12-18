"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { PageTitle } from "@/components/ui/PiTalkUI";
import { getChatThreads, type ChatThread } from "@/lib/api";
import LoadingSkeleton from "@/components/ui/LoadingSkeleton";
import EmptyState from "@/components/ui/EmptyState";
import ErrorState from "@/components/ui/ErrorState";

export default function ChatPage() {
  const router = useRouter();
  const [threads, setThreads] = useState<ChatThread[]>([]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  async function refreshThreads() {
    setLoading(true);
    setError(null);
    try { setThreads(await getChatThreads()); } catch { setError("Percakapan belum dapat dimuat."); } finally { setLoading(false); }
  }

  useEffect(() => {
    void getChatThreads()
      .then(setThreads)
      .catch(() => setError("Percakapan belum dapat dimuat."))
      .finally(() => setLoading(false));
  }, []);

  const visible = threads.filter((thread) => !search.trim() || thread.id.toLowerCase().includes(search.trim().toLowerCase()));

  return (
    <>
      <PageTitle eyebrow="OBROLANMU" title="Pesan" subtitle="Tetap terhubung dengan teman PiTalk." />
      <label className="search-box"><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Cari percakapan" /></label>
      <div className="chat-list">
        {loading ? <LoadingSkeleton count={5} /> : error ? <ErrorState message={error} onRetry={() => void refreshThreads()} /> : visible.length === 0 ? <EmptyState title="Belum ada percakapan" description="Percakapan baru akan muncul di sini." /> : visible.map((thread) => (
          <button key={thread.id} className="chat-item" onClick={() => router.push(`/chat/${thread.id}`)}>
            <span className="chat-avatar avatar-violet">PT</span>
            <span className="chat-copy"><strong>Percakapan PiTalk</strong><small>{thread.lastMessage || "Belum ada pesan"}</small></span>
            <span className="chat-meta"><small>{thread.lastMessageAt ? "Terbaru" : ""}</small></span>
          </button>
        ))}
      </div>
    </>
  );
}
