"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Bell } from "lucide-react";
import { PageTitle } from "@/components/ui/ChavodaUI";
import { createChatThread, discoverUsers, getChatThreads, getFriends, type ChatThread, type DiscoverUser, type FriendProfile } from "@/lib/api";
import LoadingSkeleton from "@/components/ui/LoadingSkeleton";
import EmptyState from "@/components/ui/EmptyState";
import ErrorState from "@/components/ui/ErrorState";
import AvatarInitial from "@/components/ui/AvatarInitial";
import GenderAgeBadge from "@/components/ui/GenderAgeBadge";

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
      <header className="chat-page-heading">
        <PageTitle eyebrow="OBROLANMU" title="Chat" subtitle="Tetap terhubung dengan teman Chavoda." />
        <Link href="/notifications" className="chat-notifications-link" aria-label="Notifikasi"><Bell size={19} /></Link>
      </header>
      <div className="section-row"><label className="search-box"><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Cari percakapan" /></label><button type="button" className="primary-button" onClick={() => setNewChatOpen((open) => !open)}>Percakapan baru</button></div>
      <div className="chat-filter-tabs" role="tablist" aria-label="Filter percakapan">
        <button type="button" role="tab" aria-selected="true" className="chat-filter-active">Semua</button>
        <button type="button" role="tab" disabled title="Status pesan belum dibaca belum tersedia">Belum dibaca</button>
        <button type="button" role="tab" disabled title="Chat grup belum tersedia">Grup</button>
      </div>
      {newChatOpen && (
        <section className="pi-form-card" aria-label="Cari pengguna untuk percakapan baru">
          {friends.length > 0 && (
            <div className="leader-list" aria-label="Teman">
              {friends.map((friend) => (
                <button type="button" className="leader-row" key={friend.uid} onClick={() => void startChat(friend.uid)}>
                  <AvatarInitial name={friend.displayName} photoURL={friend.photoURL} className="profile-avatar avatar-sm" />
                  <span className="discover-user-copy">
                    <strong>{friend.displayName}</strong>
                    <GenderAgeBadge gender={friend.gender} age={friend.age} />
                  </span>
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
                  <AvatarInitial name={user.displayName} photoURL={user.photoURL} className="profile-avatar avatar-sm" />
                  <span className="discover-user-copy">
                    <strong>{user.displayName}</strong>
                    <GenderAgeBadge gender={user.gender} age={user.age} />
                  </span>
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
            <span className="chat-avatar-wrap">
              <AvatarInitial name={thread.otherUserName ?? "Percakapan Chavoda"} photoURL={thread.otherUserPhotoURL} className="chat-avatar avatar-violet" />
            </span>
            <span className="chat-copy">
              <strong>{thread.otherUserName ?? "Percakapan Chavoda"}</strong>
              <GenderAgeBadge gender={thread.otherUserGender} age={thread.otherUserAge} />
              <small>{thread.lastMessage || "Belum ada pesan"}</small>
            </span>
            <span className="chat-meta"><small>{formatChatTime(thread.lastMessageAt)}</small></span>
          </button>
        ))}
      </div>
    </>
  );
}

function formatChatTime(value: unknown): string {
  const date = toDate(value);
  if (!date) return "";
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const messageDay = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const dayDifference = Math.floor((today.getTime() - messageDay.getTime()) / 86_400_000);
  if (dayDifference <= 0) return new Intl.DateTimeFormat("id-ID", { hour: "2-digit", minute: "2-digit" }).format(date);
  if (dayDifference === 1) return "Kemarin";
  if (dayDifference < 7) return new Intl.DateTimeFormat("id-ID", { weekday: "long" }).format(date);
  return new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short" }).format(date);
}

function toDate(value: unknown): Date | null {
  let date: Date | null = null;
  if (value instanceof Date) date = value;
  else if (typeof value === "string" || typeof value === "number") date = new Date(value);
  else if (typeof value === "object" && value !== null) {
    if ("toDate" in value && typeof value.toDate === "function") {
      const result: unknown = value.toDate();
      if (result instanceof Date) date = result;
    } else {
      const timestamp = value as { seconds?: unknown; _seconds?: unknown };
      const seconds = typeof timestamp.seconds === "number" ? timestamp.seconds : timestamp._seconds;
      if (typeof seconds === "number") date = new Date(seconds * 1000);
    }
  }
  return date && !Number.isNaN(date.getTime()) ? date : null;
}
