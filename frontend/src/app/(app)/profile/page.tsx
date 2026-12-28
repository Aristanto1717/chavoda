"use client";

import { useEffect, useState, type FormEvent } from "react";
import { signOut } from "firebase/auth";
import { useRouter } from "next/navigation";
import { Banknote, Bell, Gift, Settings, ShieldCheck, Trophy, Wallet } from "lucide-react";
import Link from "next/link";
import { useAuth } from "@/context/AuthContext";
import { useAppServices } from "@/components/layout/AppShell";
import { auth } from "@/lib/firebase";
import {
  getMyProfile,
  getMyUserProfile,
  getMyLeaderboardRank,
  getServicesStatus,
  getFriends,
  acceptFriendRequest,
  rejectFriendRequest,
  removeFriend,
  sendFriendRequest,
  discoverUsers,
  updateMyUserProfile,
  type AgeRange,
  type DiscoverUser,
  type MatchGenderPreference,
  type ProfileGender,
  type FriendProfile,
  type FriendRequest,
  type LeaderboardEntry,
  type ServicesStatus,
} from "@/lib/api";

export default function ProfilePage() {
  const { user } = useAuth();
  const { notify } = useAppServices();
  const router = useRouter();
  const [isAdmin, setIsAdmin] = useState(false);
  const [services, setServices] = useState<ServicesStatus | null>(null);
  const [weeklyRank, setWeeklyRank] = useState<LeaderboardEntry | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [profileDisplayName, setProfileDisplayName] = useState("");
  const [username, setUsername] = useState("");
  const [bio, setBio] = useState("");
  const [country, setCountry] = useState("");
  const [language, setLanguage] = useState("id");
  const [gender, setGender] = useState<ProfileGender | "">("");
  const [birthYear, setBirthYear] = useState("");
  const [genderPreference, setGenderPreference] = useState<MatchGenderPreference>("any");
  const [minimumAge, setMinimumAge] = useState("");
  const [maximumAge, setMaximumAge] = useState("");
  const [isDiscoverable, setIsDiscoverable] = useState(true);
  const [friends, setFriends] = useState<FriendProfile[]>([]);
  const [friendGender, setFriendGender] = useState<"male" | "female" | "any">("any");
  const [friendMinAge, setFriendMinAge] = useState("");
  const [friendMaxAge, setFriendMaxAge] = useState("");
  const [incomingRequests, setIncomingRequests] = useState<FriendRequest[]>([]);
  const [friendSearch, setFriendSearch] = useState("");
  const [friendResults, setFriendResults] = useState<DiscoverUser[]>([]);

  useEffect(() => {
    void getMyProfile()
      .then((profile) => {
        setIsAdmin(profile.user.role === "admin");
        setProfileDisplayName(profile.user.displayName ?? user?.displayName ?? "");
        setUsername(profile.user.username ?? "");
        setBio(profile.user.bio ?? "");
        setCountry(profile.user.country ?? "");
        setLanguage(profile.user.language ?? "id");
      })
      .catch(() => setIsAdmin(false));
    void getMyUserProfile()
      .then((profile) => {
        setProfileDisplayName(profile.displayName);
        setUsername(profile.username);
        setBio(profile.bio);
        setGender(profile.gender ?? "");
        setBirthYear(profile.birthYear === null ? "" : String(profile.birthYear));
        setGenderPreference(profile.genderPreference ?? "any");
        setMinimumAge(profile.ageRangePreference ? String(profile.ageRangePreference.min) : "");
        setMaximumAge(profile.ageRangePreference ? String(profile.ageRangePreference.max) : "");
        setIsDiscoverable(profile.isDiscoverable);
      })
      .catch(() => notify("Profil belum dapat dimuat sepenuhnya"));
    void getServicesStatus()
      .then(setServices)
      .catch(() => setServices(null));
    void getMyLeaderboardRank("weekly")
      .then(setWeeklyRank)
      .catch(() => setWeeklyRank(null));
    void getFriends()
      .then((result) => {
        setFriends(result.friends);
        setIncomingRequests(result.incoming);
      })
      .catch(() => {
        setFriends([]);
        setIncomingRequests([]);
      });
  }, [user?.displayName, notify]);
  const displayName = profileDisplayName.trim() || user?.displayName?.trim() || "Teman Chavoda";
  const initial = displayName.charAt(0).toUpperCase() || "T";

  useEffect(() => {
    const query = friendSearch.trim();
    if (!query) return;
    const parsedMin = friendMinAge ? Number(friendMinAge) : undefined;
    const parsedMax = friendMaxAge ? Number(friendMaxAge) : undefined;
    if ((parsedMin !== undefined && !Number.isInteger(parsedMin)) || (parsedMax !== undefined && !Number.isInteger(parsedMax))) return;
    const timer = window.setTimeout(() => {
      void discoverUsers({ q: query, gender: friendGender, minAge: parsedMin, maxAge: parsedMax, limit: 20 })
        .then((result) => setFriendResults(result.users))
        .catch(() => setFriendResults([]));
    }, 300);
    return () => window.clearTimeout(timer);
  }, [friendSearch, friendGender, friendMinAge, friendMaxAge]);

  async function refreshFriends() {
    const minAge = friendMinAge ? Number(friendMinAge) : undefined;
    const maxAge = friendMaxAge ? Number(friendMaxAge) : undefined;
    if ((minAge !== undefined && maxAge !== undefined && minAge > maxAge) || (minAge !== undefined && !Number.isInteger(minAge)) || (maxAge !== undefined && !Number.isInteger(maxAge))) {
      notify("Rentang umur teman tidak valid");
      return;
    }
    try {
      const result = await getFriends({ gender: friendGender, minAge, maxAge });
      setFriends(result.friends);
      setIncomingRequests(result.incoming);
    } catch (error) {
      notify(error instanceof Error ? error.message : "Daftar teman belum dapat dimuat");
    }
  }

  async function handleFriendRequest(friendUid: string) {
    await sendFriendRequest(friendUid);
    notify("Permintaan teman diproses");
    await refreshFriends();
  }

  async function handleAccept(requestId: string) {
    await acceptFriendRequest(requestId);
    notify("Permintaan teman diterima");
    await refreshFriends();
  }

  async function handleReject(requestId: string) {
    await rejectFriendRequest(requestId);
    notify("Permintaan teman ditolak");
    await refreshFriends();
  }

  async function handleRemoveFriend(friendUid: string) {
    if (!window.confirm("Hapus teman ini?")) return;
    await removeFriend(friendUid);
    notify("Teman dihapus");
    await refreshFriends();
  }

  async function handleSignOut() {
    if (auth) await signOut(auth);
    router.replace("/login");
  }

  async function handleSaveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!profileDisplayName.trim() || !username.trim()) {
      notify("Nama dan username wajib diisi");
      return;
    }
    const minAge = minimumAge ? Number(minimumAge) : undefined;
    const maxAge = maximumAge ? Number(maximumAge) : undefined;
    if ((minAge === undefined) !== (maxAge === undefined)) {
      notify("Isi kedua batas umur atau kosongkan keduanya");
      return;
    }
    const ageRangePreference: AgeRange | null = minAge !== undefined && maxAge !== undefined
      ? { min: minAge, max: maxAge }
      : null;
    try {
      await updateMyUserProfile({
        displayName: profileDisplayName.trim(),
        username: username.trim(),
        country: country.trim() || undefined,
        language: language.trim() || undefined,
        gender: gender || null,
        birthYear: birthYear ? Number(birthYear) : null,
        ageRangePreference,
        genderPreference,
        bio: bio.trim(),
        isDiscoverable,
      });
      setSettingsOpen(false);
      notify("Profil diperbarui");
    } catch (error) {
      notify(error instanceof Error ? error.message : "Profil belum dapat diperbarui");
    }
  }

  return (
    <>
      <div className="profile-cover">
        <span className="profile-cover-orb" />
        <button className="profile-settings" onClick={() => setSettingsOpen(true)} aria-label="Pengaturan"><Settings size={19} /></button>
        <div className="profile-main">
          {user?.photoURL ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img className="profile-avatar" src={user.photoURL} alt={displayName} />
          ) : <span className="profile-avatar avatar-fallback">{initial}</span>}
          <span className="verified-badge" aria-hidden="true">✓</span>
        </div>
      </div>
      <div className="profile-heading"><h1>{displayName}</h1><p>{user?.email ?? ""}</p><span className="member-badge">✦ Anggota Chavoda</span></div>
      {(!gender || !birthYear) && <p className="profile-completion-note">Lengkapi profil untuk filter match lebih akurat.</p>}
      <section className="profile-services" aria-label="Status layanan">
        <strong>Layanan</strong>
        <div>
          <span>Pi <b className={services?.pi.enabled ? "service-active" : ""}>{services?.pi.enabled ? "Aktif" : "Segera hadir"}</b></span>
          <span>LiveKit <b className={services?.livekit.enabled ? "service-active" : ""}>{services?.livekit.enabled ? "Aktif" : "Segera hadir"}</b></span>
          <span>Notifikasi <b className="service-active">Aktif</b></span>
        </div>
      </section>
      {weeklyRank && (
        <Link href="/leaderboard" className="wallet-detail-card">
          <span className="wallet-mini-icon reward-mini"><Trophy size={17} /></span>
          <span><small>Peringkat mingguan kamu</small><strong>#{weeklyRank.rank} · {weeklyRank.score} reward</strong></span>
          <span className="record-tag">Rank</span>
        </Link>
      )}
      <section className="profile-friends">
        <strong>Teman</strong>
        <div className="filter-row">
          <label><span className="sr-only">Filter gender teman</span><select value={friendGender} onChange={(event) => setFriendGender(event.target.value as typeof friendGender)}><option value="any">Semua gender</option><option value="male">Pria</option><option value="female">Wanita</option></select></label>
          <label><span className="sr-only">Umur minimum teman</span><input type="number" min="13" max="100" placeholder="Umur min" value={friendMinAge} onChange={(event) => setFriendMinAge(event.target.value)} /></label>
          <label><span className="sr-only">Umur maksimum teman</span><input type="number" min="13" max="100" placeholder="Umur maks" value={friendMaxAge} onChange={(event) => setFriendMaxAge(event.target.value)} /></label>
          <button type="button" onClick={() => void refreshFriends()}>Filter teman</button>
        </div>
        <label className="gift-field" htmlFor="friend-search"><span>Cari pengguna</span><input id="friend-search" value={friendSearch} onChange={(event) => {
          setFriendSearch(event.target.value);
          if (!event.target.value.trim()) setFriendResults([]);
        }} placeholder="Nama, username, atau UID" /></label>
        {friendResults.length > 0 && (
          <div className="leader-list">
            {friendResults.map((profile) => (
              <button type="button" className="leader-row" key={profile.uid} onClick={() => void handleFriendRequest(profile.uid)}>
                <span className="profile-avatar avatar-sm avatar-fallback">{profile.displayName.charAt(0).toUpperCase()}</span>
                <strong>{profile.displayName}{profile.age === null ? "" : ` · ${profile.age}`}</strong>
                <span className="leader-points">Tambah</span>
              </button>
            ))}
          </div>
        )}
        {incomingRequests.length > 0 && (
          <div className="leader-list">
            {incomingRequests.map((request) => (
              <div className="leader-row" key={request.id}>
                <span className="profile-avatar avatar-sm avatar-fallback">T</span>
                <strong>Permintaan teman</strong>
                <span className="leader-points">
                  <button type="button" onClick={() => void handleAccept(request.id)}>Terima</button>
                  <button type="button" onClick={() => void handleReject(request.id)}>Tolak</button>
                </span>
              </div>
            ))}
          </div>
        )}
        {friends.length === 0 ? <p>Belum ada teman.</p> : (
          <div className="leader-list">
            {friends.map((friend) => (
              <div className="leader-row" key={friend.uid}>
                <span className="profile-avatar avatar-sm avatar-fallback">{friend.displayName.charAt(0).toUpperCase()}</span>
                <strong>{friend.displayName}{friend.age === null || friend.age === undefined ? "" : ` · ${friend.age}`}</strong>
                <span className="leader-points">
                  <button type="button" onClick={() => router.push("/chat")}>Chat</button>
                  <button type="button" onClick={() => void handleRemoveFriend(friend.uid)}>Hapus</button>
                </span>
              </div>
            ))}
          </div>
        )}
      </section>
      <div className="profile-menu">
        <Link href="/wallet" className="profile-menu-item"><span><Wallet size={17} /></span><strong>Wallet & transaksi</strong><b>›</b></Link>
        <Link href="/gift" className="profile-menu-item"><span><Gift size={17} /></span><strong>Reward saya</strong><b>›</b></Link>
        <Link href="/reward" className="profile-menu-item"><span><Banknote size={17} /></span><strong>Penarikan Reward</strong><b>›</b></Link>
        <Link href="/notifications" className="profile-menu-item"><span><Bell size={17} /></span><strong>Notifikasi</strong><b>›</b></Link>
        {isAdmin && <Link href="/admin/withdrawals" className="profile-menu-item"><span><ShieldCheck size={17} /></span><strong>Admin Penarikan</strong><b>›</b></Link>}
        {isAdmin && <Link href="/admin" className="profile-menu-item"><span><ShieldCheck size={17} /></span><strong>Panel Admin</strong><b>›</b></Link>}
        <Link href="/leaderboard" className="profile-menu-item"><span><Trophy size={17} /></span><strong>Leaderboard</strong><b>›</b></Link>
        <button className="profile-menu-item" onClick={() => setSettingsOpen(true)}><span><Settings size={17} /></span><strong>Pengaturan</strong><b>›</b></button>
      </div>
      {settingsOpen && (
        <div className="room-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setSettingsOpen(false); }}>
          <form className="room-modal" role="dialog" aria-modal="true" onSubmit={handleSaveProfile}>
            <strong>Pengaturan profil</strong>
            <label><span>Nama tampil</span><input required maxLength={80} value={profileDisplayName} onChange={(event) => setProfileDisplayName(event.target.value)} /></label>
            <label><span>Username</span><input required minLength={3} maxLength={30} value={username} onChange={(event) => setUsername(event.target.value)} /></label>
            <label><span>Bio</span><textarea maxLength={240} value={bio} onChange={(event) => setBio(event.target.value)} /></label>
            <label><span>Negara (kode 2 huruf)</span><input maxLength={2} value={country} onChange={(event) => setCountry(event.target.value.toUpperCase())} /></label>
            <label><span>Bahasa</span><input maxLength={10} value={language} onChange={(event) => setLanguage(event.target.value)} /></label>
            <fieldset className="profile-filter-fieldset">
              <legend>Gender</legend>
              <label><input type="radio" name="profile-gender" checked={gender === ""} onChange={() => setGender("")} /> Belum diisi</label>
              <label><input type="radio" name="profile-gender" checked={gender === "male"} onChange={() => setGender("male")} /> Pria</label>
              <label><input type="radio" name="profile-gender" checked={gender === "female"} onChange={() => setGender("female")} /> Wanita</label>
              <label><input type="radio" name="profile-gender" checked={gender === "other"} onChange={() => setGender("other")} /> Lainnya</label>
            </fieldset>
            <label><span>Tahun lahir</span><input type="number" min="1900" max={new Date().getFullYear()} value={birthYear} onChange={(event) => setBirthYear(event.target.value)} /></label>
            <label><span>Preferensi gender match</span><select value={genderPreference} onChange={(event) => setGenderPreference(event.target.value as MatchGenderPreference)}><option value="any">Siapa saja</option><option value="male">Pria</option><option value="female">Wanita</option></select></label>
            <div className="gift-form-row">
              <label className="gift-field"><span>Umur minimal match</span><input type="number" min="13" max="100" value={minimumAge} onChange={(event) => setMinimumAge(event.target.value)} /></label>
              <label className="gift-field"><span>Umur maksimal match</span><input type="number" min="13" max="100" value={maximumAge} onChange={(event) => setMaximumAge(event.target.value)} /></label>
            </div>
            <label className="profile-discoverable-toggle"><input type="checkbox" checked={isDiscoverable} onChange={(event) => setIsDiscoverable(event.target.checked)} /> Tampilkan profil saya di pencarian teman</label>
            <button type="submit" className="primary-button">Simpan Profil</button>
            <button type="button" className="room-modal-close" onClick={() => setSettingsOpen(false)} aria-label="Tutup pengaturan">×</button>
          </form>
        </div>
      )}
      <button className="signout-button" onClick={handleSignOut}>Keluar</button>
    </>
  );
}
