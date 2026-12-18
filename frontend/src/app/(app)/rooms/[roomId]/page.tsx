"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { ArrowLeft, Mic2, Users } from "lucide-react";
import { getRoom, getRoomToken, leaveRoom, type VoiceRoom } from "@/lib/api";
import { useAppServices } from "@/components/layout/AppShell";

export default function RoomPage() {
  const params = useParams<{ roomId: string }>();
  const router = useRouter();
  const { notify } = useAppServices();
  const [room, setRoom] = useState<VoiceRoom | null>(null);
  const [loading, setLoading] = useState(true);
  const [tokenAvailable, setTokenAvailable] = useState(false);

  useEffect(() => {
    void getRoom(params.roomId)
      .then(setRoom)
      .catch(() => notify("Room tidak ditemukan"))
      .finally(() => setLoading(false));
  }, [params.roomId, notify]);

  async function handleToken() {
    try {
      const result = await getRoomToken(params.roomId);
      if (result.stub) {
        notify("Voice belum aktif (LiveKit stub)");
        setTokenAvailable(false);
      } else {
        setTokenAvailable(true);
        notify("Token LiveKit tersedia");
      }
    } catch {
      notify("Voice belum aktif (LiveKit stub)");
    }
  }

  async function handleLeave() {
    try { await leaveRoom(params.roomId); } catch { /* room detail remains available */ }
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
      {tokenAvailable && <button className="room-leave-button" type="button" onClick={() => notify("Voice client LiveKit menyusul")}>Gabung Voice</button>}
      <button className="room-leave-button" type="button" onClick={() => void handleLeave()}>Keluar</button>
    </div>
  );
}
