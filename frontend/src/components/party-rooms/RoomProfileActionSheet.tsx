"use client";

import { useEffect, useState } from "react";
import { MessageCircle, UserRound, UserRoundMinus, UserRoundPlus, UserRoundX, Gift, Mic, MicOff, ShieldCheck, ShieldMinus } from "lucide-react";
import { useAppServices } from "@/components/layout/AppShell";
import AvatarInitial from "@/components/ui/AvatarInitial";
import GenderAgeBadge from "@/components/ui/GenderAgeBadge";
import {
  createChatThread,
  getFriends,
  getPublicUserProfile,
  removeFriend,
  sendFriendRequest,
  ApiError,
  type DiscoverUser,
  type FriendProfile,
  type PartyRoomRole
} from "@/lib/api";

export interface RoomParticipantProfile {
  uid: string;
  name: string;
  role: string;
  seatNumber: number;
}

interface RoomProfileActionSheetProps {
  profile: RoomParticipantProfile;
  hostId: string;
  currentUid?: string;
  memberRole?: PartyRoomRole;
  micEnabled: boolean;
  seatLocked: boolean;
  canModerate: boolean;
  canManageRoom: boolean;
  canRemoveModerator: boolean;
  busy: boolean;
  onClose: () => void;
  onGift: (recipient: { uid: string; name: string }) => void;
  onMute: (seatNumber: number, muted: boolean) => void;
  onLock: (seatNumber: number, locked: boolean) => void;
  onKick: (uid: string) => void;
  onAppointModerator: (uid: string) => void;
  onRemoveModerator: (uid: string) => void;
  onStartChat: (threadId: string) => void;
}

type FriendshipStatus = "loading" | "friend" | "pending" | "rejected" | "none" | "error";

export default function RoomProfileActionSheet({
  profile,
  hostId,
  currentUid,
  memberRole,
  micEnabled,
  seatLocked,
  canModerate,
  canManageRoom,
  canRemoveModerator,
  busy,
  onClose,
  onGift,
  onMute,
  onLock,
  onKick,
  onAppointModerator,
  onRemoveModerator,
  onStartChat
}: RoomProfileActionSheetProps) {
  const { notify } = useAppServices();
  const [publicProfile, setPublicProfile] = useState<FriendProfile | DiscoverUser | null>(null);
  const [friendship, setFriendship] = useState<FriendshipStatus>("loading");
  const [profileLoading, setProfileLoading] = useState(true);
  const [friendBusy, setFriendBusy] = useState(false);
  const [chatBusy, setChatBusy] = useState(false);
  const [profileError, setProfileError] = useState("");

  const isSelf = profile.uid === currentUid;
  const isHost = profile.uid === hostId || profile.role === "host";
  const displayName = publicProfile?.displayName || profile.name || "Peserta";

  useEffect(() => {
    let active = true;
    void getFriends()
      .then((result) => {
        if (!active) return;
        const friend = result.friends.find((entry) => entry.uid === profile.uid);
        const pending = result.outgoing.some((entry) => entry.toUid === profile.uid)
          || result.incoming.some((entry) => entry.fromUid === profile.uid);
        if (friend) {
          setPublicProfile(friend);
          setFriendship("friend");
        } else {
          setFriendship(pending ? "pending" : "none");
        }
      })
      .catch(() => {
        if (active) setFriendship("error");
      });
    void getPublicUserProfile(profile.uid)
      .then((result) => {
        if (!active) return;
        setPublicProfile(result);
      })
      .catch((error: unknown) => {
        if (active && !(error instanceof ApiError && error.status === 404)) {
          setProfileError(error instanceof Error ? error.message : "Profil publik belum dapat dimuat.");
        }
      })
      .finally(() => {
        if (active) setProfileLoading(false);
      });
    return () => { active = false; };
  }, [profile.uid]);

  async function handleFriendAction() {
    if (friendBusy) return;
    setFriendBusy(true);
    try {
      if (friendship === "friend") {
        if (!window.confirm(`Hapus ${displayName} dari daftar teman?`)) return;
        await removeFriend(profile.uid);
        setFriendship("none");
        notify("Teman berhasil dihapus");
      } else {
        const result = await sendFriendRequest(profile.uid);
        setFriendship(result.status === "friends" ? "friend" : result.status);
        notify(result.status === "friends"
          ? "Kalian sudah berteman"
          : result.status === "rejected"
            ? "Permintaan pertemanan sebelumnya ditolak"
            : "Permintaan pertemanan dikirim");
      }
    } catch (error) {
      notify(error instanceof Error ? error.message : "Aksi pertemanan gagal");
    } finally {
      setFriendBusy(false);
    }
  }

  async function handleStartChat() {
    if (chatBusy || friendship !== "friend") return;
    setChatBusy(true);
    try {
      const thread = await createChatThread(profile.uid);
      onStartChat(thread.id);
    } catch (error) {
      notify(error instanceof Error ? error.message : "Chat belum dapat dibuka");
    } finally {
      setChatBusy(false);
    }
  }

  function handleRemoveModerator() {
    onRemoveModerator(profile.uid);
  }

  return (
    <div className="room-ui-profile-backdrop" role="presentation" onClick={onClose}>
      <section
        className="room-ui-profile-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="room-ui-profile-title"
        onClick={(event) => event.stopPropagation()}
      >
        <button type="button" className="room-ui-sheet-close" aria-label="Tutup profil" onClick={onClose}>×</button>
        <div className="room-ui-profile-heading">
          <AvatarInitial name={displayName} photoURL={publicProfile?.photoURL} className="room-ui-profile-avatar" />
          <div>
            <h2 id="room-ui-profile-title">{displayName}</h2>
            <span>{profile.role} · Kursi {profile.seatNumber}</span>
            <GenderAgeBadge
              gender={publicProfile?.gender ?? null}
              age={publicProfile?.age}
            />
          </div>
        </div>
        {profileLoading ? (
          <p className="room-ui-profile-description">Memuat profil...</p>
        ) : publicProfile ? (
          <div className="room-ui-profile-details">
            {publicProfile.bio && <p>{publicProfile.bio}</p>}
          </div>
        ) : (
          <p className="room-ui-profile-description">{profileError || "Profil publik tidak tersedia."}</p>
        )}

        <div className="room-ui-profile-actions">
          <button type="button" disabled={isSelf || friendBusy} onClick={() => onGift({ uid: profile.uid, name: displayName })}>
            <Gift size={16} /> Kirim Gift
          </button>
          <button
            type="button"
            disabled={isSelf || friendship === "loading" || friendship === "error" || friendship === "rejected" || friendBusy}
            onClick={() => void handleFriendAction()}
            title={friendship === "pending" ? "Permintaan pertemanan sedang menunggu" : undefined}
          >
            {friendship === "friend" ? <UserRoundMinus size={16} /> : <UserRoundPlus size={16} />}
            {friendship === "friend" ? "Hapus Teman" : friendship === "pending" ? "Menunggu" : friendship === "rejected" ? "Permintaan Ditolak" : "Tambah Teman"}
          </button>
          <button
            type="button"
            disabled={isSelf || friendship !== "friend" || chatBusy}
            title={friendship !== "friend" ? "Chat hanya tersedia untuk teman" : undefined}
            onClick={() => void handleStartChat()}
          >
            <MessageCircle size={16} /> {chatBusy ? "Membuka..." : "Kirim Pesan"}
          </button>
          <button type="button" disabled title="Fitur mengikuti pengguna belum tersedia">
            <UserRound size={16} /> Ikuti
          </button>
        </div>

        {canModerate && !isHost && !isSelf && (
          <div className="room-ui-profile-moderation">
            <strong>Aksi Moderator</strong>
            {memberRole === "speaker" && <>
              <button type="button" disabled={busy} onClick={() => onMute(profile.seatNumber, micEnabled)}>
                {micEnabled ? <MicOff size={15} /> : <Mic size={15} />}
                {micEnabled ? "Mute speaker" : "Unmute speaker"}
              </button>
            </>}
            <button type="button" disabled={busy} onClick={() => onKick(profile.uid)}>
              <UserRoundX size={15} /> Keluarkan dari room
            </button>
            <button type="button" disabled={busy} onClick={() => onLock(profile.seatNumber, !seatLocked)}>
              {seatLocked ? <ShieldMinus size={15} /> : <ShieldCheck size={15} />}
              {seatLocked ? "Buka kunci kursi" : "Kunci kursi"}
            </button>
            {canManageRoom && memberRole !== "moderator" && (
              <button type="button" disabled={busy} onClick={() => onAppointModerator(profile.uid)}>
                <ShieldCheck size={15} /> Jadikan Moderator
              </button>
            )}
            {canRemoveModerator && memberRole === "moderator" && (
              <button type="button" disabled={busy} onClick={handleRemoveModerator}>
                <ShieldMinus size={15} /> Hapus Moderator
              </button>
            )}
          </div>
        )}
        <button type="button" className="room-ui-profile-dismiss" onClick={onClose}>Tutup</button>
      </section>
    </div>
  );
}
