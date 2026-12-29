"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, LockKeyhole, Mic2, MicOff, Users } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { useAppServices } from "@/components/layout/AppShell";
import {
  appointPartyRoomModerator,
  closePartyRoom,
  getPartyRoom,
  inviteToPartyRoom,
  joinPartyRoom,
  kickPartyRoomMember,
  leavePartyRoom,
  requestPartyRoomMic,
  approvePartyRoomMic,
  rejectPartyRoomMic,
  setPartyRoomSeatLocked,
  setPartyRoomSeatMuted,
  type PartyRoomDetail,
  type PartyRoomSeat
} from "@/lib/api";

export default function PartyRoomView({ initialDetail }: { initialDetail: PartyRoomDetail }) {
  const router = useRouter();
  const { user } = useAuth();
  const { notify } = useAppServices();
  const [detail, setDetail] = useState(initialDetail);
  const [password, setPassword] = useState("");
  const [inviteUid, setInviteUid] = useState("");
  const [moderatorUid, setModeratorUid] = useState("");
  const [busy, setBusy] = useState(false);
  const [syncError, setSyncError] = useState("");
  const currentUid = user?.uid;
  const currentMember = detail.members.find((member) => member.uid === currentUid);
  const canModerate = currentMember?.role === "host" || currentMember?.role === "moderator";
  const micRequest = detail.micRequests.find((item) => item.uid === currentUid);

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
    return () => window.clearInterval(timer);
  }, [refresh]);

  async function runAction(action: () => Promise<unknown>, successMessage?: string) {
    setBusy(true);
    try {
      await action();
      await refresh();
      if (successMessage) notify(successMessage);
    } catch (error) {
      notify(error instanceof Error ? error.message : "Aksi room gagal");
    } finally {
      setBusy(false);
    }
  }

  async function handleJoin() {
    await runAction(() => joinPartyRoom(detail.room.id, detail.room.type === "password" ? password : undefined), "Berhasil masuk room");
    setPassword("");
  }

  async function handleLeave() {
    setBusy(true);
    try {
      await leavePartyRoom(detail.room.id);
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

  const isMember = Boolean(currentMember);
  const seats = Array.from({ length: 10 }, (_, index): PartyRoomSeat =>
    detail.seats.find((seat) => seat.seatNumber === index + 1) ?? {
      seatNumber: index + 1,
      status: "empty" as const,
      micEnabled: false
    }
  );
  const speakers = seats.filter((seat) => seat.status === "occupied");
  const listeners = detail.members.filter((member) => member.role === "listener");

  return (
    <div className="party-room-page">
      <Link href="/explore" className="back-link"><ArrowLeft size={17} /> Kembali ke Explore</Link>
      <header className="party-room-header">
        <div>
          <span className="eyebrow">PARTY ROOM · {detail.room.category.toUpperCase()}</span>
          <h1>{detail.room.name}</h1>
          <p>{detail.room.description || "Ruang ngobrol Chavoda"}</p>
        </div>
        <span className="party-room-live">{detail.room.isLive ? "LIVE" : "DITUTUP"}</span>
      </header>
      {detail.room.welcomeMessage && <p className="party-room-welcome">{detail.room.welcomeMessage}</p>}
      {detail.room.announcement && <p className="party-room-announcement">{detail.room.announcement}</p>}
      {detail.room.rules && <details className="party-room-rules"><summary>Rules room</summary><p>{detail.room.rules}</p></details>}

      {!detail.room.isLive && <p className="party-room-notice" role="status">Room ini sudah ditutup.</p>}
      {!isMember && detail.room.isLive && (
        <section className="party-room-join">
          <p>Host: {detail.room.hostName} · {detail.room.listenerCount} pendengar</p>
          {detail.room.type === "password" && (
            <label><span>Password room</span><input type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} /></label>
          )}
          <button className="primary-button" type="button" disabled={busy} onClick={() => void handleJoin()}>{busy ? "Memproses..." : "Gabung sebagai pendengar"}</button>
        </section>
      )}

      <section className="party-seat-section">
        <div className="party-section-heading"><h2>Kursi mikrofon</h2><span>{speakers.length}/10 speaker</span></div>
        <div className="party-seat-grid">
          {seats.map((seat) => (
            <article className={`party-seat party-seat-${seat.status}`} key={seat.seatNumber}>
              <span className="party-seat-number">{seat.seatNumber}</span>
              {seat.status === "locked" ? <LockKeyhole size={20} /> : seat.status === "occupied" ? (seat.micEnabled ? <Mic2 size={20} /> : <MicOff size={20} />) : <Mic2 size={20} />}
              <strong>{seat.userName ?? (seat.status === "locked" ? "Terkunci" : "Kosong")}</strong>
              {seat.userId === detail.room.hostId && <small>Host</small>}
              {seat.userId && seat.userId !== detail.room.hostId && detail.members.find((member) => member.uid === seat.userId)?.role === "moderator" && <small>Moderator</small>}
              {canModerate && seat.status === "occupied" && (
                <>
                  <button type="button" disabled={busy} onClick={() => void runAction(
                    () => setPartyRoomSeatMuted(detail.room.id, seat.seatNumber, seat.micEnabled),
                    seat.micEnabled ? "Mikrofon dimatikan" : "Mikrofon diaktifkan"
                  )}>{seat.micEnabled ? "Mute" : "Unmute"}</button>
                  {seat.userId && seat.userId !== detail.room.hostId && <button type="button" disabled={busy} onClick={() => {
                    const targetUid = seat.userId;
                    if (targetUid) void runAction(
                      () => kickPartyRoomMember(detail.room.id, targetUid),
                      "Speaker dikeluarkan dan diblokir dari room"
                    );
                  }}>Kick</button>}
                </>
              )}
              {canModerate && seat.seatNumber !== 1 && seat.status !== "occupied" && (
                <button type="button" disabled={busy} onClick={() => void runAction(
                  () => setPartyRoomSeatLocked(detail.room.id, seat.seatNumber, seat.status !== "locked"),
                  seat.status === "locked" ? "Kursi dibuka" : "Kursi dikunci"
                )}>{seat.status === "locked" ? "Buka" : "Kunci"}</button>
              )}
            </article>
          ))}
        </div>
      </section>

      <section className="party-room-listeners">
        <div className="party-section-heading"><h2><Users size={18} /> Pendengar</h2><span>{listeners.length}</span></div>
        {listeners.length === 0 ? <p className="party-room-muted">Belum ada pendengar.</p> : listeners.map((member) => (
          <div className="party-member-row" key={member.uid}>
            <span>{member.uid === currentUid ? "Kamu" : member.uid}</span>
            <small>{member.role}</small>
            {canModerate && member.uid !== currentUid && (
              <button type="button" disabled={busy} onClick={() => void runAction(
                () => kickPartyRoomMember(detail.room.id, member.uid),
                "Pendengar dikeluarkan dan diblokir dari room"
              )}>Kick</button>
            )}
          </div>
        ))}
      </section>

      {isMember && currentMember?.role === "listener" && detail.room.isLive && (
        <section className="party-mic-request">
          <button
            className="primary-button"
            type="button"
            disabled={busy || micRequest?.status === "pending"}
            onClick={() => void runAction(
              () => requestPartyRoomMic(detail.room.id),
              "Permintaan mikrofon dikirim"
            )}
          >{micRequest?.status === "pending" ? "Permintaan mic dalam antrean" : "Minta Mic"}</button>
        </section>
      )}

      {canModerate && detail.micRequests.length > 0 && (
        <section className="party-mic-requests">
          <div className="party-section-heading"><h2>Antrean permintaan mic</h2><span>{detail.micRequests.length}</span></div>
          {detail.micRequests.map((item) => (
            <div className="party-member-row" key={item.uid}>
              <span>{item.userName}</span>
              <button type="button" disabled={busy} onClick={() => void runAction(
                () => approvePartyRoomMic(detail.room.id, item.uid),
                "Permintaan mic disetujui"
              )}>Setujui</button>
              <button type="button" disabled={busy} onClick={() => void runAction(
                () => rejectPartyRoomMic(detail.room.id, item.uid),
                "Permintaan mic ditolak"
              )}>Tolak</button>
            </div>
          ))}
        </section>
      )}

      {canModerate && (
        <section className="party-room-admin-tools">
          <h2>Moderasi room</h2>
          <form onSubmit={(event) => {
            event.preventDefault();
            if (!inviteUid.trim()) return;
            void runAction(() => inviteToPartyRoom(detail.room.id, inviteUid.trim()), "Undangan dikirim").then(() => setInviteUid(""));
          }}>
            <label><span>Undang Firebase UID</span><input value={inviteUid} onChange={(event) => setInviteUid(event.target.value)} /></label>
            <button type="submit" disabled={busy}>Undang</button>
          </form>
          {currentMember?.role === "host" && (
            <form onSubmit={(event) => {
              event.preventDefault();
              if (!moderatorUid.trim()) return;
              void runAction(() => appointPartyRoomModerator(detail.room.id, moderatorUid.trim()), "Moderator ditambahkan").then(() => setModeratorUid(""));
            }}>
              <label><span>Jadikan moderator (Firebase UID anggota)</span><input value={moderatorUid} onChange={(event) => setModeratorUid(event.target.value)} /></label>
              <button type="submit" disabled={busy}>Tambah moderator</button>
            </form>
          )}
          {currentMember?.role === "host" && <button className="party-close-room" type="button" disabled={busy} onClick={() => void handleClose()}>Tutup room</button>}
        </section>
      )}

      <section className="party-room-chat">
        <h2>Chat room</h2>
        <p>Chat teks room dan voice akan tersedia setelah integrasi LiveKit diaktifkan. Struktur kursi dan room sudah siap.</p>
      </section>

      {syncError && <p className="party-room-sync-error" role="status">Sinkronisasi tertunda: {syncError}</p>}
      {isMember && currentMember?.role !== "host" && <button className="room-leave-button" type="button" disabled={busy} onClick={() => void handleLeave()}>Keluar</button>}
    </div>
  );
}
