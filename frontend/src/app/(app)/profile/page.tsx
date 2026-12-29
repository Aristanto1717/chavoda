"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { signOut } from "firebase/auth";
import { useRouter } from "next/navigation";
import { Banknote, Bell, CalendarDays, Camera, ChevronRight, Copy, Gift, Heart, Mic2, Pencil, Settings, ShieldCheck, Trophy, Wallet } from "lucide-react";
import Link from "next/link";
import { useAuth } from "@/context/AuthContext";
import { useAppServices } from "@/components/layout/AppShell";
import { auth } from "@/lib/firebase";
import AvatarInitial from "@/components/ui/AvatarInitial";
import GenderAgeBadge from "@/components/ui/GenderAgeBadge";
import LoadingSkeleton from "@/components/ui/LoadingSkeleton";
import ErrorState from "@/components/ui/ErrorState";
import {
  getMyProfile,
  getMyUserProfile,
  getMyLeaderboardRank,
  getServicesStatus,
  getMyPartyRoom,
  getPartyRoom,
  closePartyRoom,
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
  type PartyRoom,
} from "@/lib/api";

function formatJoinedDate(value: unknown): string | null {
  let date: Date | null = null;
  if (value instanceof Date) date = value;
  else if (typeof value === "string" || typeof value === "number") date = new Date(value);
  else if (typeof value === "object" && value !== null && "toDate" in value && typeof value.toDate === "function") {
    const result: unknown = value.toDate();
    if (result instanceof Date) date = result;
  }
  if (!date || Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat("id-ID", { month: "long", year: "numeric" }).format(date);
}

export default function ProfilePage() {
  const { user } = useAuth();
  const { notify } = useAppServices();
  const router = useRouter();
  const [isAdmin, setIsAdmin] = useState(false);
  const [services, setServices] = useState<ServicesStatus | null>(null);
  const [weeklyRank, setWeeklyRank] = useState<LeaderboardEntry | null>(null);
  const [profileLoading, setProfileLoading] = useState(true);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [profilePhotoURL, setProfilePhotoURL] = useState("");
  const [joinedAt, setJoinedAt] = useState<unknown>(null);
  const [activeRoom, setActiveRoom] = useState<PartyRoom | null>(null);
  const [activeRoomSpeakers, setActiveRoomSpeakers] = useState<number | null>(null);
  const [activeRoomLoading, setActiveRoomLoading] = useState(true);
  const [closingActiveRoom, setClosingActiveRoom] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [profileDisplayName, setProfileDisplayName] = useState("");
  const [username, setUsername] = useState("");
  const [bio, setBio] = useState("");
  const [statusMessage, setStatusMessage] = useState("");
  const [interestsInput, setInterestsInput] = useState("");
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

  const loadProfile = useCallback(async () => {
    try {
      const [legacyProfile, userProfile] = await Promise.all([getMyProfile(), getMyUserProfile()]);
      setProfileError(null);
      setIsAdmin(legacyProfile.user.role === "admin");
      setProfileDisplayName(userProfile.displayName || legacyProfile.user.displayName || user?.displayName || "");
      setUsername(userProfile.username || legacyProfile.user.username || "");
      setBio(userProfile.bio || legacyProfile.user.bio || "");
      setProfilePhotoURL(userProfile.photoURL || legacyProfile.user.photoURL || user?.photoURL || "");
      setJoinedAt(legacyProfile.user.createdAt ?? userProfile.createdAt ?? null);
      setStatusMessage(userProfile.statusMessage ?? "");
      setInterestsInput((userProfile.interests ?? []).join(", "));
      setCountry(legacyProfile.user.country ?? "");
      setLanguage(legacyProfile.user.language ?? "id");
      setGender(userProfile.gender ?? "");
      setBirthYear(userProfile.birthYear === null ? "" : String(userProfile.birthYear));
      setGenderPreference(userProfile.genderPreference ?? "any");
      setMinimumAge(userProfile.ageRangePreference ? String(userProfile.ageRangePreference.min) : "");
      setMaximumAge(userProfile.ageRangePreference ? String(userProfile.ageRangePreference.max) : "");
      setIsDiscoverable(userProfile.isDiscoverable);
    } catch (error) {
      setProfileError(error instanceof Error ? error.message : "Profil belum dapat dimuat.");
    } finally {
      setProfileLoading(false);
    }
  }, [user]);

  function retryProfileLoad() {
    setProfileError(null);
    setProfileLoading(true);
    void loadProfile();
  }

  useEffect(() => {
    void Promise.resolve().then(() => loadProfile());
    void getMyPartyRoom()
      .then(async ({ room }) => {
        setActiveRoom(room);
        if (!room) {
          setActiveRoomSpeakers(null);
          return;
        }
        try {
          const detail = await getPartyRoom(room.id);
          setActiveRoomSpeakers(detail.seats.filter((seat) => seat.status === "occupied").length);
        } catch {
          setActiveRoomSpeakers(null);
        }
      })
      .catch(() => setActiveRoom(null))
      .finally(() => setActiveRoomLoading(false));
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
  }, [loadProfile]);
  const displayName = profileDisplayName.trim() || user?.displayName?.trim() || "Teman Chavoda";
  const age = birthYear && Number.isInteger(Number(birthYear))
    ? new Date().getFullYear() - Number(birthYear)
    : null;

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
        statusMessage: statusMessage.trim(),
        interests: interestsInput.split(",").map((interest) => interest.trim()).filter(Boolean).slice(0, 12),
        isDiscoverable,
      });
      setSettingsOpen(false);
      setBio(bio.trim());
      setStatusMessage(statusMessage.trim());
      setInterestsInput(interestsInput.split(",").map((interest) => interest.trim()).filter(Boolean).slice(0, 12).join(", "));
      setGender(gender);
      setBirthYear(birthYear ? String(Number(birthYear)) : "");
      notify("Profil diperbarui");
    } catch (error) {
      notify(error instanceof Error ? error.message : "Profil belum dapat diperbarui");
    }
  }

  async function copyProfileId() {
    if (!user?.uid) return;
    try {
      await navigator.clipboard.writeText(`chavoda-${user.uid.slice(0, 8)}`);
      notify("ID disalin");
    } catch (error) {
      notify(error instanceof Error ? "ID belum dapat disalin dari browser ini" : "ID belum dapat disalin");
    }
  }

  function showMediaUploadPlaceholder(): void {
    notify("Fitur ganti foto segera hadir");
  }

  async function handleCloseActiveRoom(): Promise<void> {
    if (!activeRoom || activeRoom.hostId !== user?.uid || closingActiveRoom) return;
    setClosingActiveRoom(true);
    try {
      await closePartyRoom(activeRoom.id);
      setActiveRoom(null);
      setActiveRoomSpeakers(null);
      notify("Party Room ditutup");
    } catch (error) {
      notify(error instanceof Error ? error.message : "Party Room belum dapat ditutup");
    } finally {
      setClosingActiveRoom(false);
    }
  }

  const interests = interestsInput.split(",").map((interest) => interest.trim()).filter(Boolean);
  const joinedMonth = formatJoinedDate(joinedAt);

  if (profileLoading) {
    return <section className="profile-redesign"><LoadingSkeleton count={4} /></section>;
  }
  if (profileError) {
    return <section className="profile-redesign"><ErrorState message={profileError} onRetry={retryProfileLoad} /></section>;
  }

  return (
    <>
      <main className="profile-redesign">
        <section className="profile-identity-card" aria-label="Profil saya">
          <div className="profile-cover profile-cover-redesign">
            <span className="profile-cover-orb" />
            <button type="button" className="profile-media-edit profile-cover-edit" onClick={showMediaUploadPlaceholder} aria-label="Ganti cover">
              <Camera size={16} />
            </button>
            <div className="profile-main profile-main-redesign">
              <AvatarInitial name={displayName} photoURL={profilePhotoURL} className="profile-avatar" />
              <button type="button" className="profile-media-edit profile-avatar-edit" onClick={showMediaUploadPlaceholder} aria-label="Ganti foto profil">
                <Camera size={13} />
              </button>
            </div>
          </div>
          <div className="profile-identity-content">
            <div className="profile-identity-title">
              <div>
                <h1>{displayName}</h1>
                <GenderAgeBadge gender={gender || null} age={age} />
              </div>
              <button type="button" className="profile-edit-button" onClick={() => setSettingsOpen(true)} aria-label="Edit profil">
                <Pencil size={16} />
              </button>
            </div>
            {(!gender || !birthYear) && (
              <button type="button" className="profile-completion-link" onClick={() => setSettingsOpen(true)}>
                Lengkapi profil <ChevronRight size={14} />
              </button>
            )}
            <div className="profile-id-row">
              <code>CHAVODA ID · {user?.uid ? `chavoda-${user.uid.slice(0, 8)}` : "—"}</code>
              <button type="button" onClick={() => void copyProfileId()} disabled={!user?.uid} aria-label="Salin Chavoda ID" title="Salin ID"><Copy size={15} /></button>
            </div>
            <div className="profile-status-row">
              <span>{statusMessage || "😊 Sedang menjelajah Chavoda"}</span>
              <button type="button" onClick={() => setSettingsOpen(true)} aria-label="Edit status"><Pencil size={13} /></button>
            </div>
            <p className="profile-bio">{bio.trim() || "Bio belum ditambahkan."}</p>
            <div className="profile-joined"><CalendarDays size={14} />{joinedMonth ? `Bergabung ${joinedMonth}` : "Tanggal bergabung belum tersedia"}</div>
          </div>
          <div className="profile-interests">
            <div className="profile-section-heading">
              <strong>Minat</strong>
              <button type="button" onClick={() => setSettingsOpen(true)}>{interests.length ? "Edit" : "Tambah minat"}</button>
            </div>
            {interests.length ? (
              <div className="profile-interest-tags">{interests.map((interest) => <span key={interest}>{interest}</span>)}</div>
            ) : <p className="profile-muted">Tambahkan minat agar teman lebih mengenalmu.</p>}
          </div>
        </section>

        <section className="profile-stats profile-stats-four" aria-label="Statistik profil">
          <div><strong>{friends.length}</strong><small>Mengikuti</small></div>
          <div><strong>0</strong><small>Pengikut</small></div>
          <div><strong>0</strong><small>Dikunjungi</small></div>
          <div title="Room aktif yang dapat diketahui"><strong>{activeRoom ? 1 : 0}</strong><small>Room</small></div>
        </section>

        <section className="profile-active-room">
          <div className="profile-section-heading">
            <strong>Party Room</strong>
            <span>{activeRoom ? "Aktif" : ""}</span>
          </div>
          {activeRoomLoading ? (
            <div className="profile-room-loading" role="status">Memeriksa room aktif...</div>
          ) : activeRoom ? (
            <div className="profile-room-actions">
              <Link href={`/rooms/${encodeURIComponent(activeRoom.id)}`} className="profile-room-card">
                <span className="profile-room-icon"><Mic2 size={20} /></span>
                <span className="profile-room-copy">
                  <strong>{activeRoom.name}</strong>
                  <small>{activeRoomSpeakers === null ? "Hingga 10 kursi mikrofon" : `${activeRoomSpeakers} speaker`} · {activeRoom.listenerCount} pendengar</small>
                </span>
                <ChevronRight size={18} />
              </Link>
              {activeRoom.hostId === user?.uid && <button className="profile-room-close" type="button" disabled={closingActiveRoom} onClick={() => void handleCloseActiveRoom()}>{closingActiveRoom ? "Menutup..." : "Tutup Room"}</button>}
            </div>
          ) : (
            <div className="profile-room-empty">
              <span className="profile-room-icon"><Mic2 size={20} /></span>
              <span><strong>Belum ada room aktif</strong><small>Buat room dan mulai ngobrol bersama.</small></span>
              <Link href="/rooms/create">Buat Room</Link>
            </div>
          )}
        </section>

        <section className="profile-posts">
          <div className="profile-section-heading">
            <strong>Postingan</strong>
            <button type="button" className="profile-post-tab-active">Postingan</button>
          </div>
          <div className="profile-posts-empty"><Heart size={20} /><strong>Postingan segera hadir</strong><span>Postingan dan suka akan muncul di sini saat fitur tersedia.</span></div>
        </section>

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
                  <AvatarInitial name={profile.displayName} photoURL={profile.photoURL} className="profile-avatar avatar-sm" />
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
                  <AvatarInitial name={friend.displayName} photoURL={friend.photoURL} className="profile-avatar avatar-sm" />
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
        <button className="signout-button" onClick={handleSignOut}>Keluar</button>
      </main>
      {settingsOpen && (
        <div className="room-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setSettingsOpen(false); }}>
          <form className="room-modal" role="dialog" aria-modal="true" onSubmit={handleSaveProfile}>
            <strong>Pengaturan profil</strong>
            <label><span>Nama tampil</span><input required maxLength={80} value={profileDisplayName} onChange={(event) => setProfileDisplayName(event.target.value)} /></label>
            <label><span>Username</span><input required minLength={3} maxLength={30} value={username} onChange={(event) => setUsername(event.target.value)} /></label>
            <label><span>Status</span><input maxLength={80} value={statusMessage} onChange={(event) => setStatusMessage(event.target.value)} placeholder="😊 Sedang menjelajah Chavoda" /></label>
            <label><span>Bio</span><textarea maxLength={240} value={bio} onChange={(event) => setBio(event.target.value)} /></label>
            <label><span>Minat (pisahkan dengan koma, maks. 12)</span><input maxLength={320} value={interestsInput} onChange={(event) => setInterestsInput(event.target.value)} placeholder="Humoris, Musik, Hobi rebahan" /></label>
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
    </>
  );
}
