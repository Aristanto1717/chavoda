"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/context/AuthContext";
import { useAppServices } from "@/components/layout/AppShell";
import {
  appointPartyRoomModerator,
  acceptPartyRoomInvite,
  closePartyRoom,
  declinePartyRoomInvite,
  getPartyRoom,
  getPartyRoomInvites,
  inviteToPartyRoom,
  joinPartyRoom,
  kickPartyRoomMember,
  leavePartyRoom,
  requestPartyRoomMic,
  approvePartyRoomMic,
  rejectPartyRoomMic,
  revokePartyRoomInvite,
  setPartyRoomSelfMic,
  setPartyRoomSeatLocked,
  setPartyRoomSeatMuted,
  type PartyRoomDetail,
  type PartyRoomInvite,
  type PartyRoomSeat
} from "@/lib/api";
import RoomHeader from "./RoomHeader";
import RoomAnnouncement from "./RoomAnnouncement";
import MicrophoneSeatGrid from "./MicrophoneSeatGrid";
import ParticipantList from "./ParticipantList";
import RoomChat from "./RoomChat";
import RoomControls from "./RoomControls";

export default function PartyRoomView({ initialDetail }: { initialDetail: PartyRoomDetail }) {
  const router = useRouter();
  const { user } = useAuth();
  const { notify } = useAppServices();
  const [detail, setDetail] = useState(initialDetail);
  const [password, setPassword] = useState("");
  const [inviteUid, setInviteUid] = useState("");
  const [moderatorUid, setModeratorUid] = useState("");
  const [roomInvites, setRoomInvites] = useState<PartyRoomInvite[]>([]);
  const [busy, setBusy] = useState(false);
  const [syncError, setSyncError] = useState("");
  const [moreOpen, setMoreOpen] = useState(false);
  const [muteOpen, setMuteOpen] = useState(false);
  const [selectedProfile, setSelectedProfile] = useState<{ uid: string; name: string; role: string; seatNumber: number } | null>(null);
  const currentUid = user?.uid;
  const currentMember = detail.members.find((member) => member.uid === currentUid);
  const canModerate = currentMember?.role === "host" || currentMember?.role === "moderator";
  const currentSeat = detail.seats.find((seat) => seat.status === "occupied" && seat.userId === currentUid);
  const canUseMic = Boolean(currentSeat && (
    currentMember?.role === "host" || currentMember?.role === "moderator" || currentMember?.role === "speaker"
  ));
  const micRequest = detail.micRequests.find((item) => item.uid === currentUid);
  const seats = Array.from({ length: 10 }, (_, index): PartyRoomSeat =>
    detail.seats.find((seat) => seat.seatNumber === index + 1) ?? {
      seatNumber: index + 1,
      status: "empty",
      micEnabled: false
    }
  );
  const occupiedUids = new Set(seats.filter((seat) => seat.status === "occupied").map((seat) => seat.userId));
  const listenerCount = detail.members.filter(
    (member) => member.uid !== detail.room.hostId && !occupiedUids.has(member.uid)
  ).length;

  const refresh = useCallback(async () => {
    try {
      setDetail(await getPartyRoom(detail.room.id));
      setSyncError("");
    } catch (error) {
      setSyncError(error instanceof Error ? error.message : "Room belum dapat disinkronkan");
    }
  }, [detail.room.id]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void refresh();
    }, 3000);
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [refresh]);

  useEffect(() => {
    if (!moreOpen || !canModerate) return;
    let active = true;
    void getPartyRoomInvites(detail.room.id)
      .then((invites) => { if (active) setRoomInvites(invites); })
      .catch((error: unknown) => { if (active) notify(error instanceof Error ? error.message : "Undangan belum dapat dimuat"); });
    return () => { active = false; };
  }, [canModerate, detail.room.id, moreOpen, notify]);

  async function runAction(action: () => Promise<unknown>, successMessage?: string): Promise<boolean> {
    setBusy(true);
    try {
      await action();
      await refresh();
      if (successMessage) notify(successMessage);
      return true;
    } catch (error) {
      notify(error instanceof Error ? error.message : "Aksi room gagal");
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function handleJoin() {
    const joined = await runAction(
      () => joinPartyRoom(detail.room.id, detail.room.type === "password" ? password : undefined),
      "Berhasil masuk room"
    );
    if (joined) setPassword("");
  }

  async function handleAcceptInvite() {
    setBusy(true);
    try {
      await acceptPartyRoomInvite(detail.room.id);
      await joinPartyRoom(detail.room.id);
      setDetail(await getPartyRoom(detail.room.id));
      notify("Undangan diterima, kamu bergabung sebagai pendengar");
    } catch (error) {
      notify(error instanceof Error ? error.message : "Undangan belum dapat diterima");
    } finally {
      setBusy(false);
    }
  }

  async function handleDeclineInvite() {
    setBusy(true);
    try {
      await declinePartyRoomInvite(detail.room.id);
      notify("Undangan ditolak");
      router.replace("/explore");
    } catch (error) {
      notify(error instanceof Error ? error.message : "Undangan belum dapat ditolak");
      setBusy(false);
    }
  }

  async function handleExit() {
    if (!currentMember) {
      router.replace("/explore");
      return;
    }
    setBusy(true);
    try {
      await leavePartyRoom(detail.room.id);
      notify("Keluar dari room");
      router.replace("/explore");
    } catch (error) {
      notify(error instanceof Error ? error.message : "Gagal keluar room");
      setBusy(false);
    }
  }

  async function handleClose() {
    setBusy(true);
    try {
      await closePartyRoom(detail.room.id);
      notify("Party room ditutup");
      router.replace("/explore");
    } catch (error) {
      notify(error instanceof Error ? error.message : "Gagal menutup room");
      setBusy(false);
    }
  }

  function handleGift() {
    router.push("/gift");
  }

  function handleRequestMic() {
    void runAction(
      () => requestPartyRoomMic(detail.room.id),
      "Permintaan bicara dikirim ke host"
    );
  }

  function handleSelfMic() {
    if (!currentSeat || !canUseMic) return;
    const micEnabled = !currentSeat.micEnabled;
    void runAction(
      () => setPartyRoomSelfMic(detail.room.id, micEnabled),
      micEnabled ? "Mikrofon pribadi diaktifkan" : "Mikrofon pribadi dimatikan"
    );
  }

  function handleKick(uid: string) {
    void runAction(
      () => kickPartyRoomMember(detail.room.id, uid),
      "Peserta dikeluarkan dari room"
    );
  }

  const isMember = Boolean(currentMember);
  const currentRole = currentMember?.role;
  const canRaiseHand = currentRole === "listener";
  const muteTargets = seats.filter((seat) => {
    if (seat.status !== "occupied" || !seat.userId || seat.userId === detail.room.hostId || seat.userId === currentUid) return false;
    const member = detail.members.find((item) => item.uid === seat.userId);
    return member?.role === "speaker" || member?.role === "moderator";
  });
  const muteContent = (
    <div className="room-ui-management">
      <strong>Mute atau unmute speaker</strong>
      {muteTargets.length === 0 ? <p>Tidak ada speaker lain yang dapat dimute.</p> : muteTargets.map((seat) => (
        <button
          type="button"
          key={seat.seatNumber}
          disabled={busy}
          onClick={() => {
            void runAction(
              () => setPartyRoomSeatMuted(detail.room.id, seat.seatNumber, seat.micEnabled),
              seat.micEnabled ? "Mikrofon speaker dimatikan" : "Mikrofon speaker diaktifkan"
            ).then((success) => { if (success) setMuteOpen(false); });
          }}
        >{seat.micEnabled ? "Mute" : "Unmute"} · {seat.userName || seat.userId}</button>
      ))}
    </div>
  );

  const moreContent = (
    <div className="room-ui-management">
      {detail.room.rules && <details><summary>Peraturan room</summary><p>{detail.room.rules}</p></details>}
      {canModerate && (
        <>
          <form onSubmit={(event) => {
            event.preventDefault();
            if (!inviteUid.trim()) return;
            void runAction(
              () => inviteToPartyRoom(detail.room.id, inviteUid.trim()),
              "Undangan room dikirim"
            ).then((success) => { if (success) setInviteUid(""); });
          }}>
            <label htmlFor="party-room-invite">Undang dengan Chavoda ID atau username</label>
            <div>
              <input id="party-room-invite" value={inviteUid} onChange={(event) => setInviteUid(event.target.value)} />
              <button type="submit" disabled={busy || !inviteUid.trim()}>Undang</button>
            </div>
          </form>
          <div className="room-ui-management-invites">
            <strong>Undangan aktif</strong>
            {roomInvites.length === 0 ? <p>Belum ada undangan pending.</p> : roomInvites.map((invite) => (
              <div key={invite.uid}>
                <span>{invite.uid}</span>
                <button type="button" disabled={busy} onClick={() => {
                  void runAction(
                    () => revokePartyRoomInvite(detail.room.id, invite.uid),
                    "Undangan dibatalkan"
                  ).then((success) => {
                    if (success) setRoomInvites((current) => current.filter((entry) => entry.uid !== invite.uid));
                  });
                }}>Cabut</button>
              </div>
            ))}
          </div>
          {currentRole === "host" && (
            <form onSubmit={(event) => {
              event.preventDefault();
              if (!moderatorUid.trim()) return;
              void runAction(
                () => appointPartyRoomModerator(detail.room.id, moderatorUid.trim()),
                "Moderator ditambahkan"
              ).then((success) => { if (success) setModeratorUid(""); });
            }}>
              <label htmlFor="party-room-moderator">Jadikan moderator (Firebase UID anggota)</label>
              <div>
                <input id="party-room-moderator" value={moderatorUid} onChange={(event) => setModeratorUid(event.target.value)} />
                <button type="submit" disabled={busy || !moderatorUid.trim()}>Tambah</button>
              </div>
            </form>
          )}
          {currentRole === "host" && detail.room.isLive && (
            <button type="button" className="room-ui-close" disabled={busy} onClick={() => void handleClose()}>
              Tutup room untuk semua
            </button>
          )}
        </>
      )}
    </div>
  );

  return (
    <div className="room-ui-page">
      <RoomHeader
        room={detail.room}
        listenerCount={listenerCount}
        canInvite={canModerate}
        busy={busy}
        onInvite={() => setMoreOpen(true)}
        onToggleMore={() => setMoreOpen((open) => !open)}
        onExit={() => void handleExit()}
      />
      <RoomAnnouncement
        hostName={detail.room.hostName}
        welcomeMessage={detail.room.welcomeMessage}
        announcement={detail.room.announcement}
      />
      {detail.room.description && <p className="room-ui-description">{detail.room.description}</p>}
      {!detail.room.isLive && <p className="room-ui-closed" role="status">Room ini sudah ditutup.</p>}
      {!isMember && detail.room.isLive && (
        <section className="room-ui-join">
          {detail.room.visibility === "locked" ? (
            <>
              <p>Room ini hanya untuk pengguna yang mendapat undangan.</p>
              {detail.inviteStatus === "pending" ? (
                <div className="room-ui-invite-actions">
                  <button className="room-ui-primary" type="button" disabled={busy} onClick={() => void handleAcceptInvite()}>{busy ? "Memproses..." : "Terima & Gabung"}</button>
                  <button type="button" disabled={busy} onClick={() => void handleDeclineInvite()}>Tolak</button>
                </div>
              ) : detail.inviteStatus === "accepted" ? (
                <button className="room-ui-primary" type="button" disabled={busy} onClick={() => void handleJoin()}>{busy ? "Memproses..." : "Gabung sebagai pendengar"}</button>
              ) : <p>Undangan tidak tersedia atau sudah kedaluwarsa.</p>}
            </>
          ) : (
            <>
              <p>Masuk sebagai pendengar untuk ikut chat dan mengangkat tangan.</p>
              {detail.room.type === "password" && (
                <label htmlFor="party-room-password">Password room
                  <input id="party-room-password" type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} />
                </label>
              )}
              <button className="room-ui-primary" type="button" disabled={busy} onClick={() => void handleJoin()}>
                {busy ? "Memproses..." : "Gabung sebagai pendengar"}
              </button>
            </>
          )}
        </section>
      )}

      <MicrophoneSeatGrid
        room={detail.room}
        seats={detail.seats}
        members={detail.members}
        currentUid={currentUid}
        canModerate={canModerate}
        canRequestMic={canRaiseHand && detail.room.isLive}
        requestPending={micRequest?.status === "pending"}
        busy={busy}
        onRequestMic={handleRequestMic}
        onMute={(seatNumber, muted) => void runAction(
          () => setPartyRoomSeatMuted(detail.room.id, seatNumber, muted),
          muted ? "Mikrofon dimatikan" : "Mikrofon diaktifkan"
        )}
        onKick={handleKick}
        onLock={(seatNumber, locked) => void runAction(
          () => setPartyRoomSeatLocked(detail.room.id, seatNumber, locked),
          locked ? "Kursi dikunci" : "Kursi dibuka"
        )}
        onViewProfile={setSelectedProfile}
      />

      <div className="room-ui-content-grid">
        <RoomChat
          roomId={detail.room.id}
          isMember={isMember}
          isLive={detail.room.isLive}
          currentUid={currentUid}
          onOpenGifts={handleGift}
        />
        <ParticipantList
          room={detail.room}
          members={detail.members}
          seats={seats}
          micRequests={detail.micRequests}
          currentUid={currentUid}
          canModerate={canModerate}
          busy={busy}
          onMute={(seatNumber, muted) => void runAction(
            () => setPartyRoomSeatMuted(detail.room.id, seatNumber, muted),
            muted ? "Mikrofon dimatikan" : "Mikrofon diaktifkan"
          )}
          onKick={handleKick}
          onApprove={(uid) => void runAction(
            () => approvePartyRoomMic(detail.room.id, uid),
            "Permintaan mic disetujui"
          )}
          onReject={(uid) => void runAction(
            () => rejectPartyRoomMic(detail.room.id, uid),
            "Permintaan mic ditolak"
          )}
        />
      </div>

      {syncError && <p className="room-ui-sync-error" role="status">Sinkronisasi room tertunda: {syncError}</p>}
      {!isMember && !detail.room.isLive && <button className="room-ui-back" type="button" onClick={() => router.replace("/explore")}>Kembali ke Explore</button>}
      {selectedProfile && (
        <div className="room-ui-profile-backdrop" role="presentation" onClick={() => setSelectedProfile(null)}>
          <section
            className="room-ui-profile-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="room-ui-profile-title"
            onClick={(event) => event.stopPropagation()}
          >
            <h2 id="room-ui-profile-title">Profil peserta</h2>
            <strong>{selectedProfile.name}</strong>
            <span>{selectedProfile.role} · Kursi {selectedProfile.seatNumber}</span>
            <button type="button" onClick={() => setSelectedProfile(null)}>Tutup</button>
          </section>
        </div>
      )}
      <RoomControls
        isMember={isMember}
        isLive={detail.room.isLive}
        canUseMic={canUseMic}
        micEnabled={currentSeat?.micEnabled ?? false}
        canModerate={canModerate}
        canRaiseHand={canRaiseHand}
        requestPending={micRequest?.status === "pending"}
        busy={busy}
        moreOpen={moreOpen}
        moreContent={moreContent}
        muteOpen={muteOpen}
        muteContent={muteContent}
        onToggleMore={() => setMoreOpen((open) => !open)}
        onToggleMute={() => setMuteOpen((open) => !open)}
        onToggleMic={handleSelfMic}
        onRaiseHand={handleRequestMic}
        onOpenGifts={handleGift}
        onLeave={() => void handleExit()}
      />
    </div>
  );
}
