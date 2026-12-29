"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/context/AuthContext";
import { useAppServices } from "@/components/layout/AppShell";
import { QuickAction, SectionHeading } from "@/components/ui/ChavodaUI";
import { formatNumber, formatPi } from "@/components/ui/format";
import { CalendarDays, Gift, Headphones, Mic2, Trophy, Wallet } from "lucide-react";
import Link from "next/link";
import PartyRoomInviteControl from "@/components/party-rooms/PartyRoomInviteControl";
import { closePartyRoom, getChatThreads, getMyLeaderboardRank, getMyPartyRoom, joinRoom, listRooms, type ChatThread, type LeaderboardEntry, type PartyRoom, type VoiceRoom } from "@/lib/api";

export default function DashboardPage() {
  const { user } = useAuth();
  const router = useRouter();
  const { notify, wallet, walletLoading } = useAppServices();
  const displayName = user?.displayName?.trim() || "Teman";
  const initial = displayName.charAt(0).toUpperCase() || "T";
  const [weeklyRank, setWeeklyRank] = useState<LeaderboardEntry | null>(null);
  const [popularRooms, setPopularRooms] = useState<VoiceRoom[]>([]);
  const [chatThreads, setChatThreads] = useState<ChatThread[]>([]);
  const [myPartyRoom, setMyPartyRoom] = useState<PartyRoom | null>(null);
  const [myPartyRoomLoading, setMyPartyRoomLoading] = useState(true);
  const [closingMyRoom, setClosingMyRoom] = useState(false);

  useEffect(() => {
    void getMyLeaderboardRank("weekly")
      .then(setWeeklyRank)
      .catch(() => setWeeklyRank(null));
  }, [user?.uid]);

  useEffect(() => {
    void listRooms()
      .then((rooms) => setPopularRooms(rooms.slice(0, 4)))
      .catch(() => setPopularRooms([]));
    void getChatThreads()
      .then((page) => setChatThreads(page.threads.slice(0, 5)))
      .catch(() => setChatThreads([]));
  }, []);

  useEffect(() => {
    let active = true;
    void getMyPartyRoom()
      .then(({ room }) => { if (active) setMyPartyRoom(room); })
      .catch((error: unknown) => { if (active) notify(error instanceof Error ? error.message : "Room Saya belum dapat dimuat"); })
      .finally(() => { if (active) setMyPartyRoomLoading(false); });
    return () => { active = false; };
  }, [notify, user?.uid]);

  async function closeMyPartyRoom() {
    if (!myPartyRoom) return;
    setClosingMyRoom(true);
    try {
      await closePartyRoom(myPartyRoom.id);
      setMyPartyRoom(null);
      notify("Party Room ditutup");
    } catch (error) {
      notify(error instanceof Error ? error.message : "Party Room belum dapat ditutup");
    } finally {
      setClosingMyRoom(false);
    }
  }

  async function joinPopularRoom(room: VoiceRoom) {
    try {
      await joinRoom(room.id);
      router.push(`/rooms/${room.id}`);
    } catch (error) {
      notify(error instanceof Error ? error.message : "Gagal masuk room");
    }
  }

  return (
    <>
      <div className="welcome-row">
        <div>
          <span className="eyebrow">CHAVODA · CHAT VOICE DATING</span>
          <h1>Hai, {displayName} <span className="wave">✦</span></h1>
          <p>Suaramu bisa membuat hari seseorang lebih seru.</p>
        </div>
        {user?.photoURL ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img className="profile-avatar avatar-lg" src={user.photoURL} alt={displayName} />
        ) : <span className="profile-avatar avatar-lg avatar-fallback">{initial}</span>}
      </div>

      <Link href="/match" className="match-hero">
        <span className="hero-orb orb-one" /><span className="hero-orb orb-two" />
        <span className="hero-copy">
          <span className="hero-kicker"><span className="live-dot" /> TEMAN BARU MENUNGGU</span>
          <strong>Random<br />Voice Match</strong>
          <small>Ngobrol seru dengan teman baru</small>
          <span className="hero-cta">Mulai cari teman <span aria-hidden="true">→</span></span>
        </span>
        <span className="hero-mic"><Mic2 size={35} fill="currentColor" /></span>
        <span className="hero-sparkle sparkle-a">✦</span><span className="hero-sparkle sparkle-b">✧</span>
      </Link>

      <div className="quick-actions">
        <QuickAction icon={Mic2} label="Voice Match" tint="lavender" href="/match" />
        <QuickAction icon={Headphones} label="Voice Room" tint="peach" href="/explore" />
        <QuickAction icon={Gift} label="Kirim Gift" tint="pink" href="/gift" />
        <QuickAction icon={Trophy} label="Ranking" tint="gold" href="/leaderboard" />
        <QuickAction icon={CalendarDays} label="Event" tint="lavender" href="/events" />
      </div>

      <SectionHeading title="Room Saya" href="/explore" action="Explore" />
      {myPartyRoomLoading ? <div className="transaction-state">Memuat Room Saya...</div> : myPartyRoom ? (
        <article className="party-room-card dashboard-my-room">
          <div className="party-room-card-info">
            <strong>{myPartyRoom.name}</strong>
            <small>{myPartyRoom.category} · {myPartyRoom.listenerCount} pendengar · {myPartyRoom.visibility === "locked" ? "Locked" : "Publik"}</small>
          </div>
          <div className="party-room-card-actions">
            <Link href={`/rooms/${encodeURIComponent(myPartyRoom.id)}`}>Buka</Link>
            <button type="button" disabled={closingMyRoom} onClick={() => void closeMyPartyRoom()}>{closingMyRoom ? "Menutup..." : "Tutup"}</button>
          </div>
          {myPartyRoom.visibility === "locked" && <PartyRoomInviteControl roomId={myPartyRoom.id} />}
        </article>
      ) : <div className="empty-state"><strong>Belum ada room aktif</strong><small>Buat Party Room untuk mulai mengundang teman.</small></div>}

      <SectionHeading title="Room populer" href="/explore" />
      <div className="room-list">
        {popularRooms.length === 0 ? (
          <div className="empty-state"><strong>Belum ada room</strong><small>Room aktif akan muncul di sini.</small></div>
        ) : popularRooms.map((room) => (
          <article className="room-card" key={room.id}>
            <div className="room-art room-lilac"><span>{room.category === "musik" ? "🎧" : room.category === "game" ? "🎮" : "💬"}</span><i className="room-live"><span /> LIVE</i></div>
            <div className="room-info"><div><strong>{room.name}</strong><small>{room.topic}</small></div><button onClick={() => void joinPopularRoom(room)}>Masuk</button></div>
            <div className="room-foot"><span>{room.listenerCount} pendengar</span><span>🇮🇩 Indonesia</span></div>
          </article>
        ))}
      </div>

      <SectionHeading title="Poin & wallet kamu" href="/wallet" action="Detail" />
      <div className="balance-card">
        <div className="balance-card-top">
          <div><span className="balance-label"><Wallet size={14} /> Gift Credit</span><strong>{walletLoading ? "…" : formatNumber(wallet?.giftCredit)}</strong></div>
          <span className="balance-coin">P</span>
        </div>
        <div className="balance-divider" />
        <div className="balance-secondary">
          <span><small>Pi Asset</small><strong>π {walletLoading ? "…" : formatPi(wallet?.piAsset)}</strong></span>
          <span><small>Withdrawable Reward</small><strong>{walletLoading ? "…" : `${formatNumber(wallet?.withdrawableReward)} PI`}</strong></span>
          <Link href="/wallet" aria-label="Buka wallet">→</Link>
        </div>
      </div>

      {weeklyRank && <Link href="/leaderboard" className="wallet-detail-card"><span className="wallet-mini-icon reward-mini"><Trophy size={17} /></span><span><small>Peringkat mingguan kamu</small><strong>#{weeklyRank.rank} · {formatNumber(weeklyRank.score)} reward</strong></span><span className="record-tag">Rank</span></Link>}

      <SectionHeading title="Percakapan terbaru" href="/chat" action="Jelajahi" />
      <div className="online-strip">
        {chatThreads.length === 0 ? (
          <Link href="/chat" className="online-person"><span className="online-avatar online-tone-0">PT</span><small>Mulai chat</small></Link>
        ) : chatThreads.map((thread, index) => {
          const name = thread.otherUserName ?? "Percakapan Chavoda";
          return (
            <Link key={thread.id} href={`/chat/${thread.id}`} className="online-person">
              <span className={`online-avatar online-tone-${index % 5}`}>{name.charAt(0).toUpperCase()}<i /></span><small>{name}</small>
            </Link>
          );
        })}
      </div>
    </>
  );
}
