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
  removePartyRoomModerator,
  revokePartyRoomInvite,
  setPartyRoomLocked,
  setPartyRoomSelfMic,
  setPartyRoomSeatLocked,
  setPartyRoomSeatMuted,
  takePartyRoomSeat,
  type PartyRoomDetail,
  type PartyRoomInvite,
  type PartyRoomSeat
} from "@/lib/api";
import PartyRoomGiftModal, { type PartyRoomGiftRecipient } from "./PartyRoomGiftModal";
import RoomProfileActionSheet, { type RoomParticipantProfile } from "./RoomProfileActionSheet";
import RoomHeader from "./RoomHeader";
import RoomAnnouncement from "./RoomAnnouncement";
import MicrophoneSeatGrid from "./MicrophoneSeatGrid";
import ParticipantList from "./ParticipantList";
import RoomChat from "./RoomChat";
import RoomControls from "./RoomControls";

export default function PartyRoomView({ initialDetail }: { initialDetail: PartyRoomDetail }) {
  const router = useRouter();
  const { user } = useAuth();
  const {
    notify,
    roomSession,
    roomSyncError,
    registerRoomSession,
    updateRoomSession,
    minimizeRoomSession,
    clearRoomSession
  } = useAppServices();
  const [localDetail, setLocalDetail] = useState(initialDetail);
  const detail = roomSession?.roomId === initialDetail.room.id ? roomSession.detail : localDetail;
  const [password, setPassword] = useState("");
  const [inviteUid, setInviteUid] = useState("");
  const [roomInvites, setRoomInvites] = useState<PartyRoomInvite[]>([]);
  const [busy, setBusy] = useState(false);
  const [syncError, setSyncError] = useState("");
  const [moreOpen, setMoreOpen] = useState(false);
  const [muteOpen, setMuteOpen] = useState(false);
  const [selectedProfile, setSelectedProfile] = useState<RoomParticipantProfile | null>(null);
  const [giftOpen, setGiftOpen] = useState(false);
  const [giftRecipient, setGiftRecipient] = useState<PartyRoomGiftRecipient | null>(null);
  const currentUid = user?.uid;
  const currentMember = detail.members.find((member) => member.uid === currentUid);
  const isMember = Boolean(currentMember);
  const isReturningHost = Boolean(currentUid && currentUid === detail.room.hostId && !currentMember);
  const canModerate = currentMember?.role === "host"
    || currentMember?.role === "moderator"
    || currentMember?.actingHost === true;
  const canManageRoom = currentMember?.role === "host" || currentMember?.actingHost === true;
  const canRemoveModerator = currentUid === detail.room.hostId && currentMember?.role === "host";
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
  const speakerCount = seats.filter((seat) => seat.status === "occupied").length;

  useEffect(() => {
    if (!moreOpen && !selectedProfile && !giftOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setMoreOpen(false);
      setSelectedProfile(null);
      setGiftOpen(false);
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [giftOpen, moreOpen, selectedProfile]);

  const updateDetail = useCallback((updated: PartyRoomDetail) => {
    setLocalDetail(updated);
    updateRoomSession(updated);
  }, [updateRoomSession]);

  const refresh = useCallback(async () => {
    try {
      const updated = await getPartyRoom(detail.room.id);
      updateDetail(updated);
      setSyncError("");
    } catch (error) {
      setSyncError(error instanceof Error ? error.message : "Room belum dapat disinkronkan");
    }
  }, [detail.room.id, updateDetail]);

  useEffect(() => {
    if (currentMember) registerRoomSession(detail);
  }, [currentMember, detail, registerRoomSession]);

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
      updateDetail(await getPartyRoom(detail.room.id));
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
      clearRoomSession();
      router.replace("/explore");
      return;
    }
    setBusy(true);
    try {
      await leavePartyRoom(detail.room.id);
      clearRoomSession();
      notify(currentMember.role === "host"
        ? "Keluar sebagai host; room tetap aktif"
        : "Keluar dari room");
      router.replace("/explore");
    } catch (error) {
      notify(error instanceof Error ? error.message : "Gagal keluar room");
      setBusy(false);
    }
  }

  async function copyRoomId() {
    try {
      await navigator.clipboard.writeText(detail.room.id);
      notify("ID room disalin");
    } catch {
      notify("ID room belum dapat disalin dari browser ini");
    }
  }

  async function handleClose() {
    setBusy(true);
    try {
      await closePartyRoom(detail.room.id);
      clearRoomSession();
      notify("Party room ditutup");
      router.replace("/explore");
    } catch (error) {
      notify(error instanceof Error ? error.message : "Gagal menutup room");
      setBusy(false);
    }
  }

  function handleGift(recipient?: PartyRoomGiftRecipient) {
    if (!isMember) {
      notify("Gabung room untuk mengirim gift kepada peserta.");
      return;
    }
    setSelectedProfile(null);
    setGiftRecipient(recipient ?? null);
    setGiftOpen(true);
  }

  function handleStartChat(threadId: string) {
    if (currentMember) {
      registerRoomSession(detail);
      minimizeRoomSession();
    }
    setSelectedProfile(null);
    router.push(`/chat/${encodeURIComponent(threadId)}`);
  }

  function handleAppointModerator(uid: string) {
    void runAction(
      () => appointPartyRoomModerator(detail.room.id, uid),
      "Moderator ditambahkan"
    ).then((success) => { if (success) setSelectedProfile(null); });
  }

  function handleRemoveModerator(uid: string) {
    void runAction(
      () => removePartyRoomModerator(detail.room.id, uid),
      "Moderator dihapus"
    ).then((success) => { if (success) setSelectedProfile(null); });
  }

  async function shareRoom() {
    const link = `${window.location.origin}/rooms/${encodeURIComponent(detail.room.id)}`;
    try {
      await navigator.clipboard.writeText(link);
      notify("Link room berhasil disalin");
    } catch (error) {
      notify(error instanceof Error ? "Clipboard tidak tersedia; salin link room dari address bar." : "Link room belum dapat disalin.");
    }
  }

  function handleRequestMic() {
    const takeableSeat = detail.seats.find((seat) => seat.canTake);
    if (takeableSeat) {
      void runAction(
        () => takePartyRoomSeat(detail.room.id, takeableSeat.seatNumber),
        "Kursi mikrofon berhasil diambil"
      );
      return;
    }
    void runAction(
      () => requestPartyRoomMic(detail.room.id),
      "Permintaan bicara dikirim ke host"
    );
  }

  function handleTakeSeat(seatNumber: number) {
    void runAction(
      () => takePartyRoomSeat(detail.room.id, seatNumber),
      `Kursi ${seatNumber} berhasil diambil`
    );
  }

  function handleToggleRoomLock() {
    const locked = detail.room.visibility !== "locked";
    void runAction(
      () => setPartyRoomLocked(detail.room.id, locked),
      locked ? "Room dikunci; hanya anggota dan undangan yang dapat masuk" : "Room dibuka untuk publik"
    );
  }

  function handleMinimize() {
    registerRoomSession(detail);
    minimizeRoomSession();
    router.push("/dashboard");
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

  const currentRole = currentMember?.role;
  const canRaiseHand = currentRole === "listener";
  const muteTargets = seats.filter((seat) => {
    if (seat.status !== "occupied" || !seat.userId || seat.userId === detail.room.hostId || seat.userId === currentUid) return false;
    const member = detail.members.find((item) => item.uid === seat.userId);
    return member?.role === "speaker";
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
      <div className="room-ui-room-overview">
        <strong>{detail.room.name}</strong>
        <span>Host: {detail.room.hostName}</span>
        <span>{detail.room.visibility === "locked" ? "Room terkunci" : "Room publik"} · {detail.members.length} peserta</span>
        <button type="button" disabled={busy} onClick={() => void shareRoom()}>Salin link room</button>
      </div>
      {detail.room.rules && <details><summary>Peraturan room</summary><p>{detail.room.rules}</p></details>}
      {canManageRoom && detail.room.isLive && (
        <button type="button" disabled={busy} onClick={handleToggleRoomLock}>
          {detail.room.visibility === "locked" ? "Buka room untuk publik" : "Kunci room"}
        </button>
      )}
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
          {canManageRoom && (
            <div className="room-ui-management-moderators">
              <strong>Kelola moderator</strong>
              {detail.members.filter((member) => member.uid !== detail.room.hostId).length === 0 ? (
                <p>Belum ada peserta lain.</p>
              ) : detail.members.filter((member) => member.uid !== detail.room.hostId).map((member) => (
                <div key={member.uid}>
                  <span>{member.userName || member.uid}</span>
                  {member.role === "moderator" ? (
                    canRemoveModerator ? (
                      <button type="button" disabled={busy} onClick={() => handleRemoveModerator(member.uid)}>Hapus Moderator</button>
                    ) : <small>Moderator</small>
                  ) : (
                    <button type="button" disabled={busy} onClick={() => handleAppointModerator(member.uid)}>Jadikan Moderator</button>
                  )}
                </div>
              ))}
            </div>
          )}
          {currentRole === "host" && detail.room.isLive && (
            <button type="button" className="room-ui-close" disabled={busy} onClick={() => {
              if (window.confirm("Tutup room untuk semua peserta?")) void handleClose();
            }}>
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
        speakerCount={speakerCount}
        canInvite={canModerate}
        canManageRoom={canManageRoom}
        canMinimize={isMember}
        busy={busy}
        onInvite={() => setMoreOpen(true)}
        onToggleRoomLock={handleToggleRoomLock}
        onToggleMore={() => setMoreOpen((open) => !open)}
        onMinimize={handleMinimize}
        onExit={() => void handleExit()}
        onBack={() => router.push("/explore")}
        onCopyRoomId={() => void copyRoomId()}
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
              {isReturningHost ? (
                <>
                  <p>Room Anda masih aktif. Bergabung kembali sebagai host.</p>
                  <button className="room-ui-primary" type="button" disabled={busy} onClick={() => void handleJoin()}>
                    {busy ? "Memproses..." : "Kembali sebagai host"}
                  </button>
                </>
              ) : <>
              <p>Room ini hanya untuk pengguna yang mendapat undangan.</p>
              {detail.inviteStatus === "pending" ? (
                <div className="room-ui-invite-actions">
                  <button className="room-ui-primary" type="button" disabled={busy} onClick={() => void handleAcceptInvite()}>{busy ? "Memproses..." : "Terima & Gabung"}</button>
                  <button type="button" disabled={busy} onClick={() => void handleDeclineInvite()}>Tolak</button>
                </div>
              ) : detail.inviteStatus === "accepted" ? (
                <button className="room-ui-primary" type="button" disabled={busy} onClick={() => void handleJoin()}>{busy ? "Memproses..." : "Gabung sebagai pendengar"}</button>
              ) : <p>Undangan tidak tersedia atau sudah kedaluwarsa.</p>}
              </>}
            </>
          ) : (
            <>
              <p>{isReturningHost ? "Room Anda masih aktif. Bergabung kembali sebagai host." : "Masuk sebagai pendengar untuk ikut chat dan mengangkat tangan."}</p>
              {detail.room.type === "password" && (
                <label htmlFor="party-room-password">Password room
                  <input id="party-room-password" type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} />
                </label>
              )}
              <button className="room-ui-primary" type="button" disabled={busy} onClick={() => void handleJoin()}>
                {busy ? "Memproses..." : isReturningHost ? "Kembali sebagai host" : "Gabung sebagai pendengar"}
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
        canRequestMic={canRaiseHand && detail.room.isLive && detail.availableSeats === 0}
        requestPending={micRequest?.status === "pending"}
        busy={busy}
        onRequestMic={handleRequestMic}
        onTakeSeat={handleTakeSeat}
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

      {(syncError || roomSyncError) && (
        <p className="room-ui-sync-error" role="status">
          Sinkronisasi room tertunda: {syncError || roomSyncError}
        </p>
      )}
      {!isMember && !detail.room.isLive && <button className="room-ui-back" type="button" onClick={() => router.replace("/explore")}>Kembali ke Explore</button>}
      {moreOpen && (
        <div className="room-ui-sheet-backdrop" role="presentation" onClick={() => setMoreOpen(false)}>
          <section
            className="room-ui-more-sheet"
            role="dialog"
            aria-modal="true"
            aria-labelledby="room-ui-more-title"
            onClick={(event) => event.stopPropagation()}
          >
            <header>
              <h2 id="room-ui-more-title">Lainnya</h2>
              <button type="button" aria-label="Tutup menu lainnya" onClick={() => setMoreOpen(false)}>×</button>
            </header>
            {moreContent}
          </section>
        </div>
      )}
      {selectedProfile && (
        <RoomProfileActionSheet
          key={selectedProfile.uid}
          profile={selectedProfile}
          hostId={detail.room.hostId}
          currentUid={currentUid}
          memberRole={detail.members.find((member) => member.uid === selectedProfile.uid)?.role}
          micEnabled={detail.seats.find((seat) => seat.seatNumber === selectedProfile.seatNumber)?.micEnabled ?? false}
          seatLocked={detail.seats.find((seat) => seat.seatNumber === selectedProfile.seatNumber)?.locked ?? false}
          canModerate={canModerate}
          canManageRoom={canManageRoom}
          canRemoveModerator={canRemoveModerator}
          busy={busy}
          onClose={() => setSelectedProfile(null)}
          onGift={handleGift}
          onMute={(seatNumber, muted) => void runAction(
            () => setPartyRoomSeatMuted(detail.room.id, seatNumber, muted),
            muted ? "Mikrofon dimatikan" : "Mikrofon diaktifkan"
          )}
          onLock={(seatNumber, locked) => void runAction(
            () => setPartyRoomSeatLocked(detail.room.id, seatNumber, locked),
            locked ? "Kursi dikunci" : "Kursi dibuka"
          )}
          onKick={(uid) => {
            handleKick(uid);
            setSelectedProfile(null);
          }}
          onAppointModerator={handleAppointModerator}
          onRemoveModerator={handleRemoveModerator}
          onStartChat={handleStartChat}
        />
      )}
      {giftOpen && (
        <PartyRoomGiftModal
          currentUid={currentUid}
          recipients={detail.members.map((member) => ({ uid: member.uid, name: member.userName || member.uid }))}
          fixedRecipient={giftRecipient}
          onClose={() => setGiftOpen(false)}
        />
      )}
      <RoomControls
        isMember={isMember}
        isLive={detail.room.isLive}
        canUseMic={canUseMic}
        canTakeSeat={isMember && detail.room.isLive && detail.availableSeats > 0 && seats.some((seat) => seat.canTake)}
        micEnabled={currentSeat?.micEnabled ?? false}
        canModerate={canModerate}
        canRaiseHand={canRaiseHand}
        requestPending={micRequest?.status === "pending"}
        busy={busy}
        moreOpen={moreOpen}
        muteOpen={muteOpen}
        muteContent={muteContent}
        onToggleMore={() => setMoreOpen((open) => !open)}
        onToggleMute={() => setMuteOpen((open) => !open)}
        onToggleMic={handleSelfMic}
        onRaiseHand={handleRequestMic}
        onOpenGifts={handleGift}
        onLeave={() => void handleExit()}
        onReaction={() => notify("Reaksi segera hadir")}
      />
    </div>
  );
}
