"use client";

import { useEffect, useState } from "react";
import { useAuth } from "@/context/AuthContext";
import { useAppServices } from "@/components/layout/AppShell";
import { QuickAction, RoomCard, SectionHeading, type RoomInfo } from "@/components/ui/PiTalkUI";
import { formatNumber, formatPi } from "@/components/ui/format";
import { CalendarDays, Gift, Headphones, Mic2, Trophy, Wallet } from "lucide-react";
import Link from "next/link";
import { getMyLeaderboardRank, type LeaderboardEntry } from "@/lib/api";

const popularRooms: RoomInfo[] = [
  { title: "Musik Santai", subtitle: "2.5k pendengar", emoji: "🎧", tone: "room-lilac", people: "12 orang" },
  { title: "Game Zone", subtitle: "1.8k pendengar", emoji: "🎮", tone: "room-peach", people: "8 orang" },
];

const onlineFriends = ["Nadia", "Raka", "Dewi", "Bima", "Ayu"];

export default function DashboardPage() {
  const { user } = useAuth();
  const { notify, wallet, walletLoading } = useAppServices();
  const displayName = user?.displayName?.trim() || "Teman";
  const initial = displayName.charAt(0).toUpperCase() || "T";
  const [weeklyRank, setWeeklyRank] = useState<LeaderboardEntry | null>(null);

  useEffect(() => {
    void getMyLeaderboardRank("weekly")
      .then(setWeeklyRank)
      .catch(() => setWeeklyRank(null));
  }, [user?.uid]);

  return (
    <>
      <div className="welcome-row">
        <div>
          <span className="eyebrow">PITALK · KOMUNITAS SUARA</span>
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

      <SectionHeading title="Room populer" href="/explore" />
      <div className="room-list">
        {popularRooms.map((room) => <RoomCard key={room.title} room={room} onJoin={() => notify("Segera hadir")} />)}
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

      <SectionHeading title="Teman sedang online" href="/chat" action="Jelajahi" />
      <div className="online-strip">
        {onlineFriends.map((name, index) => (
          <button key={name} className="online-person" onClick={() => notify("Segera hadir")}>
            <span className={`online-avatar online-tone-${index}`}>{name.charAt(0)}<i /></span><small>{name}</small>
          </button>
        ))}
      </div>
    </>
  );
}
