"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { PageTitle } from "@/components/ui/ChavodaUI";
import { createChatThread, discoverUsers, getChatThreads, getFriends, type ChatThread, type DiscoverUser, type FriendProfile } from "@/lib/api";
import LoadingSkeleton from "@/components/ui/LoadingSkeleton";
import EmptyState from "@/components/ui/EmptyState";
import ErrorState from "@/components/ui/ErrorState";

export default function ChatPage() {
  const router = useRouter();
  const [threads, setThreads] = useState<ChatThread[]>([]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [newChatOpen, setNewChatOpen] = useState(false);
  const [userQuery, setUserQuery] = useState("");
  const [users, setUsers] = useState<DiscoverUser[]>([]);
  const [userLoading, setUserLoading] = useState(false);
  const [friends, setFriends] = useState<FriendProfile[]>([]);
  const [userGender, setUserGender] = useState<"male" | "female" | "any">("any");
  const [userMinAge, setUserMinAge] = useState("");
  const [userMaxAge, setUserMaxAge] = useState("");

  async function refreshThreads() {
    setLoading(true);
    setError(null);
    try { const page = await getChatThreads(); setThreads(page.threads); } catch { setError("Percakapan belum dapat dimuat."); } finally { setLoading(false); }
  }

  useEffect(() => {
    void getChatThreads()
      .then((page) => setThreads(page.threads))
      .catch(() => setError("Percakapan belum dapat dimuat."))
      .finally(() => setLoading(false));
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void getChatThreads()
          .then((page) => setThreads(page.threads))
          .catch(() => undefined);
      }
    }, 10_000);
    void getFriends()
      .then((result) => setFriends(result.friends))
      .catch(() => setFriends([]));
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!newChatOpen) return;
    const query = userQuery.trim();
    if (!query) return;
    const minAge = userMinAge ? Number(userMinAge) : undefined;
    const maxAge = userMaxAge ? Number(userMaxAge) : undefined;
    let active = true;
    const timer = window.setTimeout(() => {
      void discoverUsers({ q: query, gender: userGender, minAge, maxAge, limit: 20 })
        .then((result) => { if (active) setUsers(result.users); })
        .catch(() => { if (active) setUsers([]); })
        .finally(() => { if (active) setUserLoading(false); });
    }, 300);
    return () => { active = false; window.clearTimeout(timer); };
  }, [newChatOpen, userQuery, userGender, userMinAge, userMaxAge]);

  async function startChat(userId: string) {
    try {
      const thread = await createChatThread(userId);
      setNewChatOpen(false);
      setUserQuery("");
      await refreshThreads();
      router.push(`/chat/${thread.id}`);
    } catch (createError) {
      setError(createError instanceof Error ? createError.message : "Percakapan belum dapat dibuat.");
    }
  }

  const visible = threads.filter((thread) => {
    if (!search.trim()) return true;
    const needle = search.trim().toLowerCase();
    return thread.id.toLowerCase().includes(needle)
      || (thread.otherUserName ?? "").toLowerCase().includes(needle)
      || thread.lastMessage.toLowerCase().includes(needle);
  });

  return (
    <>
      <PageTitle eyebrow="OBROLANMU" title="Pesan" subtitle="Tetap terhubung dengan teman Chavoda." />
      <div className="section-row"><label className="search-box"><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Cari percakapan" /></label><button type="button" className="primary-button" onClick={() => setNewChatOpen((open) => !open)}>Percakapan baru</button></div>
      {newChatOpen && (
        <section className="pi-form-card" aria-label="Cari pengguna untuk percakapan baru">
          {friends.length > 0 && (
            <div className="leader-list" aria-label="Teman">
              {friends.map((friend) => (
                <button type="button" className="leader-row" key={friend.uid} onClick={() => void startChat(friend.uid)}>
                  <span className="profile-avatar avatar-sm avatar-fallback">{friend.displayName.charAt(0).toUpperCase()}</span>
                  <strong>{friend.displayName}</strong>
                  <span className="leader-points">Chat teman</span>
                </button>
              ))}
            </div>
          )}
          <label className="gift-field" htmlFor="chat-user-search"><span>Cari pengguna</span><input id="chat-user-search" value={userQuery} onChange={(event) => {
            setUserQuery(event.target.value);
            setUserLoading(Boolean(event.target.value.trim()));
            if (!event.target.value.trim()) setUsers([]);
          }} placeholder="Nama, username, atau UID" /></label>
          <div className="filter-row">
            <label><span className="sr-only">Gender calon teman chat</span><select value={userGender} onChange={(event) => setUserGender(event.target.value as typeof userGender)}><option value="any">Semua gender</option><option value="male">Pria</option><option value="female">Wanita</option></select></label>
            <label><span className="sr-only">Umur minimum calon teman chat</span><input type="number" min="13" max="100" placeholder="Umur min" value={userMinAge} onChange={(event) => setUserMinAge(event.target.value)} /></label>
            <label><span className="sr-only">Umur maksimum calon teman chat</span><input type="number" min="13" max="100" placeholder="Umur maks" value={userMaxAge} onChange={(event) => setUserMaxAge(event.target.value)} /></label>
          </div>
          {userLoading ? <div className="transaction-state">Mencari pengguna...</div> : users.length > 0 ? (
            <div className="leader-list">
              {users.map((user) => (
                <button type="button" className="leader-row" key={user.uid} onClick={() => void startChat(user.uid)}>
                  <span className="profile-avatar avatar-sm avatar-fallback">{user.displayName.charAt(0).toUpperCase()}</span>
                  <strong>{user.displayName}{user.age === null ? "" : ` · ${user.age}`}</strong>
                  <span className="leader-points">Mulai chat</span>
                </button>
              ))}
            </div>
          ) : userQuery.trim() ? <div className="empty-state"><strong>Pengguna tidak ditemukan</strong></div> : null}
        </section>
      )}
      <div className="chat-list">
        {loading ? <LoadingSkeleton count={5} /> : error ? <ErrorState message={error} onRetry={() => void refreshThreads()} /> : visible.length === 0 ? <EmptyState title="Belum ada percakapan" description="Percakapan baru akan muncul di sini." /> : visible.map((thread) => (
          <button key={thread.id} className="chat-item" onClick={() => router.push(`/chat/${thread.id}`)}>
            <span className="chat-avatar avatar-violet">{(thread.otherUserName ?? "PT").charAt(0).toUpperCase()}</span>
            <span className="chat-copy"><strong>{thread.otherUserName ?? "Percakapan Chavoda"}</strong><small>{thread.lastMessage || "Belum ada pesan"}</small></span>
            <span className="chat-meta"><small>{thread.lastMessageAt ? "Terbaru" : ""}</small></span>
          </button>
        ))}
      </div>
    </>
  );
}
