"use client";

import { useEffect, useState } from "react";
import { Crown, Star } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { getLeaderboard, getMyLeaderboardRank, type LeaderboardEntry, type LeaderboardPeriod } from "@/lib/api";
import { PageTitle } from "@/components/ui/ChavodaUI";
import LoadingSkeleton from "@/components/ui/LoadingSkeleton";
import EmptyState from "@/components/ui/EmptyState";
import ErrorState from "@/components/ui/ErrorState";

const tabs: Array<{ label: string; period: LeaderboardPeriod }> = [
  { label: "Mingguan", period: "weekly" },
  { label: "Bulanan", period: "monthly" },
  { label: "Tahunan", period: "yearly" },
];
const numberFormat = new Intl.NumberFormat("id-ID");

function initial(name: string): string {
  return name.trim().charAt(0).toUpperCase() || "P";
}

export default function LeaderboardPage() {
  const { user } = useAuth();
  const [period, setPeriod] = useState<LeaderboardPeriod>("weekly");
  const [leaders, setLeaders] = useState<LeaderboardEntry[]>([]);
  const [myRank, setMyRank] = useState<LeaderboardEntry | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let active = true;
    void getLeaderboard(period, 20)
      .then((entries) => { if (active) setLeaders(entries); })
      .catch(() => { if (active) setError("Leaderboard belum dapat dimuat."); })
      .finally(() => { if (active) setLoading(false); });
    void getMyLeaderboardRank(period)
      .then((entry) => { if (active) setMyRank(entry); })
      .catch(() => { if (active) setMyRank(null); });
    return () => { active = false; };
  }, [period, retry]);

  const podium = leaders.slice(0, 3);
  const rest = leaders.slice(3);

  return (
    <>
      <PageTitle eyebrow="KOMUNITAS CHAVODA" title="Leaderboard" subtitle="Kenali suara yang aktif di komunitas." />
      <div className="leaderboard-tabs">{tabs.map((tab) => <button key={tab.period} className={period === tab.period ? "selected" : ""} onClick={() => { setLoading(true); setError(null); setPeriod(tab.period); }}>{tab.label}</button>)}</div>

      {loading ? <><LoadingSkeleton variant="card" count={1} /><LoadingSkeleton count={5} /></> : error ? (
        <ErrorState message={error} onRetry={() => { setLoading(true); setError(null); setRetry((value) => value + 1); }} />
      ) : leaders.length === 0 ? (
        <>
          <EmptyState title="Belum ada data leaderboard" description="Reward akan muncul setelah pengguna aktif." />
          {myRank && <div className="leader-row leader-self-row"><span className="leader-rank">{String(myRank.rank).padStart(2, "0")}</span><span className="profile-avatar avatar-sm avatar-fallback">{initial(myRank.displayName)}</span><strong>{myRank.displayName}</strong><span className="leader-points">{numberFormat.format(myRank.score)} reward</span></div>}
        </>
      ) : (
        <>
          {myRank && !leaders.some((leader) => leader.uid === user?.uid) && (
            <div className="leader-row leader-self-row"><span className="leader-rank">{String(myRank.rank).padStart(2, "0")}</span><span className="profile-avatar avatar-sm avatar-fallback">{initial(myRank.displayName)}</span><strong>{myRank.displayName} · Kamu</strong><span className="leader-points">{numberFormat.format(myRank.score)} reward</span></div>
          )}
          {podium.length > 0 && <div className="podium">
            {podium[1] && <div className={`podium-person second ${podium[1].uid === user?.uid ? "leader-self" : ""}`}><span className="profile-avatar avatar-md avatar-fallback">{initial(podium[1].displayName)}</span><strong>{podium[1].displayName}</strong><small>{numberFormat.format(podium[1].score)} reward</small><span>2</span></div>}
            {podium[0] && <div className={`podium-person first ${podium[0].uid === user?.uid ? "leader-self" : ""}`}><Crown size={24} className="crown-icon" /><span className="profile-avatar avatar-lg avatar-fallback">{initial(podium[0].displayName)}</span><strong>{podium[0].displayName}</strong><small>{numberFormat.format(podium[0].score)} reward</small><span>1</span></div>}
            {podium[2] && <div className={`podium-person third ${podium[2].uid === user?.uid ? "leader-self" : ""}`}><span className="profile-avatar avatar-md avatar-fallback">{initial(podium[2].displayName)}</span><strong>{podium[2].displayName}</strong><small>{numberFormat.format(podium[2].score)} reward</small><span>3</span></div>}
          </div>}
          <div className="leader-list">
            {rest.map((leader) => <div key={leader.uid} className={`leader-row ${leader.uid === user?.uid ? "leader-self-row" : ""}`}><span className="leader-rank">{String(leader.rank).padStart(2, "0")}</span><span className="profile-avatar avatar-sm avatar-fallback">{initial(leader.displayName)}</span><strong>{leader.displayName}</strong><span className="leader-points"><Star size={13} fill="currentColor" /> {numberFormat.format(leader.score)} reward</span></div>)}
          </div>
        </>
      )}
    </>
  );
}
