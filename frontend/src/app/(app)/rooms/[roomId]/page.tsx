"use client";

import { useEffect, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { ArrowLeft, Mic2, Users } from "lucide-react";
import Link from "next/link";
import { ApiError, getPartyRoom, getRoom, getRoomToken, heartbeatRoom, joinRoom, leaveRoom, type PartyRoomDetail, type VoiceRoom } from "@/lib/api";
import { useAppServices } from "@/components/layout/AppShell";
import VoiceRoomClient from "@/components/voice/VoiceRoomClient";
import PartyRoomView from "@/components/party-rooms/PartyRoomView";

export default function RoomPage() {
  const params = useParams<{ roomId: string }>();
  const [partyDetail, setPartyDetail] = useState<PartyRoomDetail | null>(null);
  const [mode, setMode] = useState<"loading" | "party" | "voice" | "error">("loading");
  const [lockedRoom, setLockedRoom] = useState(false);

  useEffect(() => {
    let active = true;
    void getPartyRoom(params.roomId).then((detail) => {
      if (!active) return;
      setPartyDetail(detail);
      setMode("party");
    }).catch((error: unknown) => {
      if (!active) return;
      if (error instanceof ApiError && error.status === 404) {
        setMode("voice");
      } else {
        setLockedRoom(error instanceof ApiError && error.code === "ROOM_LOCKED_NO_INVITE");
        setMode("error");
      }
    });
    return () => { active = false; };
  }, [params.roomId]);

  if (mode === "loading") return <div className="transaction-state">Memuat room...</div>;
  if (mode === "party" && partyDetail) return <PartyRoomView initialDetail={partyDetail} />;
  if (mode === "voice") return <LegacyVoiceRoomPage />;
  return lockedRoom
    ? <div className="empty-state"><strong>Room ini terkunci</strong><small>Hanya host, anggota, atau pengguna dengan undangan aktif yang dapat membukanya.</small><Link href="/explore">Kembali ke Explore</Link></div>
    : <div className="empty-state"><strong>Room tidak dapat dimuat</strong><small>Periksa akses room atau coba lagi.</small></div>;
}

function LegacyVoiceRoomPage() {
  const params = useParams<{ roomId: string }>();
  const router = useRouter();
  const { notify } = useAppServices();
  const [room, setRoom] = useState<VoiceRoom | null>(null);
  const [loading, setLoading] = useState(true);
  const [tokenAvailable, setTokenAvailable] = useState(false);
  const [voiceOpen, setVoiceOpen] = useState(false);
  const [voiceToken, setVoiceToken] = useState("");
  const [voiceUrl, setVoiceUrl] = useState("");
  const membershipRef = useRef(false);

  useEffect(() => {
    let active = true;
    let heartbeatTimer: number | undefined;
    void (async () => {
      try {
        await getRoom(params.roomId);
        const joinedRoom = await joinRoom(params.roomId);
        if (!active) {
          await leaveRoom(params.roomId);
          return;
        }
        membershipRef.current = true;
        setRoom(joinedRoom);
        heartbeatTimer = window.setInterval(() => {
          void heartbeatRoom(params.roomId).catch(() => notify("Aktivitas room belum dapat dicatat"));
        }, 60_000);
      } catch {
        if (active) notify("Room tidak dapat dimasuki");
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
      if (heartbeatTimer !== undefined) window.clearInterval(heartbeatTimer);
      if (membershipRef.current) {
        void leaveRoom(params.roomId)
          .then(() => { membershipRef.current = false; })
          .catch(() => notify("Keluar room belum tersinkron ke server"));
      }
    };
  }, [params.roomId, notify]);

  async function handleToken() {
    try {
      const result = await getRoomToken(params.roomId);
      if (result.stub) {
        notify("Voice belum aktif (LiveKit stub)");
        setTokenAvailable(false);
      } else if (result.token && result.url) {
        setVoiceToken(result.token);
        setVoiceUrl(result.url);
        setTokenAvailable(true);
        notify("Token LiveKit tersedia");
      } else {
        notify("Voice belum aktif (token LiveKit tidak tersedia)");
        setTokenAvailable(false);
      }
    } catch {
      notify("Voice belum aktif (LiveKit stub)");
    }
  }

  async function handleLeave() {
    setVoiceOpen(false);
    const shouldLeave = membershipRef.current;
    membershipRef.current = false;
    try {
      if (shouldLeave) await leaveRoom(params.roomId);
    } catch {
      membershipRef.current = shouldLeave;
      notify("Keluar room belum tersinkron ke server");
    }
    notify("Keluar dari room");
    router.replace("/explore");
  }

  if (loading) return <div className="transaction-state">Memuat room...</div>;
  if (!room) return <div className="empty-state"><strong>Room tidak ditemukan</strong></div>;

  return (
    <div className="room-detail">
      <button className="back-link" type="button" onClick={() => router.push("/explore")}><ArrowLeft size={17} /> Kembali</button>
      <div className="room-detail-art"><Mic2 size={35} /><span>{room.isLive ? "LIVE" : "OFFLINE"}</span></div>
      <h1>{room.name}</h1>
      <p>{room.topic}</p>
      <small>Host: {room.hostName}</small>
      <div className="room-detail-listeners"><Users size={16} /> {room.listenerCount} pendengar</div>
      <button className="primary-button" type="button" onClick={() => void handleToken()}><Mic2 size={17} /> Ambil Token</button>
      {tokenAvailable && !voiceOpen && <button className="room-leave-button" type="button" onClick={() => setVoiceOpen(true)}>Gabung Voice</button>}
      <button className="room-leave-button" type="button" onClick={() => void handleLeave()}>Keluar</button>
      {voiceOpen && (
        <div className="voice-room-overlay" role="dialog" aria-modal="true" aria-label="Panggilan LiveKit">
          <VoiceRoomClient
            token={voiceToken}
            url={voiceUrl}
            roomName={room.name}
            onLeave={() => void handleLeave()}
          />
        </div>
      )}
    </div>
  );
}
