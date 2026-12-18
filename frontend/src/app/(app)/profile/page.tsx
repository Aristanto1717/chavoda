"use client";

import { useEffect, useState } from "react";
import { signOut } from "firebase/auth";
import { useRouter } from "next/navigation";
import { Banknote, Bell, Gift, Settings, ShieldCheck, Trophy, Wallet } from "lucide-react";
import Link from "next/link";
import { useAuth } from "@/context/AuthContext";
import { useAppServices } from "@/components/layout/AppShell";
import { auth } from "@/lib/firebase";
import { getMyProfile, getServicesStatus, type ServicesStatus } from "@/lib/api";

export default function ProfilePage() {
  const { user } = useAuth();
  const { notify } = useAppServices();
  const router = useRouter();
  const [isAdmin, setIsAdmin] = useState(false);
  const [services, setServices] = useState<ServicesStatus | null>(null);

  useEffect(() => {
    void getMyProfile()
      .then((profile) => setIsAdmin(profile.user.role === "admin"))
      .catch(() => setIsAdmin(false));
    void getServicesStatus()
      .then(setServices)
      .catch(() => setServices(null));
  }, []);
  const displayName = user?.displayName?.trim() || "Teman PiTalk";
  const initial = displayName.charAt(0).toUpperCase() || "T";

  async function handleSignOut() {
    if (auth) await signOut(auth);
    router.replace("/login");
  }

  return (
    <>
      <div className="profile-cover">
        <span className="profile-cover-orb" />
        <button className="profile-settings" onClick={() => notify("Segera hadir")} aria-label="Pengaturan"><Settings size={19} /></button>
        <div className="profile-main">
          {user?.photoURL ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img className="profile-avatar" src={user.photoURL} alt={displayName} />
          ) : <span className="profile-avatar avatar-fallback">{initial}</span>}
          <span className="verified-badge" aria-hidden="true">✓</span>
        </div>
      </div>
      <div className="profile-heading"><h1>{displayName}</h1><p>{user?.email ?? ""}</p><span className="member-badge">✦ Anggota PiTalk</span></div>
      <section className="profile-services" aria-label="Status layanan">
        <strong>Layanan</strong>
        <div>
          <span>Pi <b className={services?.pi.enabled ? "service-active" : ""}>{services?.pi.enabled ? "Aktif" : "Segera hadir"}</b></span>
          <span>LiveKit <b className={services?.livekit.enabled ? "service-active" : ""}>{services?.livekit.enabled ? "Aktif" : "Segera hadir"}</b></span>
          <span>Notifikasi <b className={services?.notifications.enabled ? "service-active" : ""}>{services?.notifications.enabled ? "Aktif" : "Segera hadir"}</b></span>
        </div>
      </section>
      <div className="profile-menu">
        <Link href="/wallet" className="profile-menu-item"><span><Wallet size={17} /></span><strong>Wallet & transaksi</strong><b>›</b></Link>
        <Link href="/gift" className="profile-menu-item"><span><Gift size={17} /></span><strong>Reward saya</strong><b>›</b></Link>
        <Link href="/reward" className="profile-menu-item"><span><Banknote size={17} /></span><strong>Penarikan Reward</strong><b>›</b></Link>
        <Link href="/notifications" className="profile-menu-item"><span><Bell size={17} /></span><strong>Notifikasi</strong><b>›</b></Link>
        {isAdmin && <Link href="/admin/withdrawals" className="profile-menu-item"><span><ShieldCheck size={17} /></span><strong>Admin Penarikan</strong><b>›</b></Link>}
        <Link href="/leaderboard" className="profile-menu-item"><span><Trophy size={17} /></span><strong>Leaderboard</strong><b>›</b></Link>
        <button className="profile-menu-item" onClick={() => notify("Segera hadir")}><span><Settings size={17} /></span><strong>Pengaturan</strong><b>›</b></button>
      </div>
      <button className="signout-button" onClick={handleSignOut}>Keluar</button>
    </>
  );
}
