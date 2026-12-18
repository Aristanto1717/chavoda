"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, ChevronDown, Mic2, ShieldCheck } from "lucide-react";
import { useAppServices } from "@/components/layout/AppShell";
import { getMatchStatus, getServicesStatus, joinMatch, leaveMatch, type MatchStatus } from "@/lib/api";

export default function MatchPage() {
  const router = useRouter();
  const { notify } = useAppServices();
  const [status, setStatus] = useState<MatchStatus["status"]>("idle");
  const [roomId, setRoomId] = useState<string>();
  const [seconds, setSeconds] = useState(0);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const [livekitEnabled, setLivekitEnabled] = useState(false);

  useEffect(() => {
    void getServicesStatus().then((status) => setLivekitEnabled(status.livekit.enabled)).catch(() => setLivekitEnabled(false));
    return () => { if (timerRef.current) clearInterval(timerRef.current); };
  }, []);

  async function pollStatus() {
    try {
      const result = await getMatchStatus();
      setStatus(result.status);
      if (result.roomId) setRoomId(result.roomId);
    } catch {
      notify("Status match belum dapat dimuat");
    }
  }

  async function startMatch() {
    if (!livekitEnabled) {
      notify("Segera hadir");
      return;
    }
    try {
      const initial = await joinMatch();
      setStatus(initial.status);
      if (initial.roomId) setRoomId(initial.roomId);
      setSeconds(0);
      if (timerRef.current) clearInterval(timerRef.current);
      timerRef.current = setInterval(() => {
        setSeconds((value) => {
          const next = value + 2;
          if (next >= 60) {
            if (timerRef.current) clearInterval(timerRef.current);
            void leaveMatch();
            setStatus("idle");
            notify("Tidak ditemukan pasangan");
          }
          return next;
        });
        void pollStatus();
      }, 2000);
    } catch (error) {
      notify(error instanceof Error ? error.message : "Gagal mulai match");
    }
  }

  async function cancelMatch() {
    if (timerRef.current) clearInterval(timerRef.current);
    try { await leaveMatch(); } finally { setStatus("idle"); setRoomId(undefined); setSeconds(0); }
  }
  return (
    <div className="match-screen">
      <Link href="/dashboard" className="back-link" aria-label="Kembali ke dashboard"><ArrowLeft size={17} /> Kembali</Link>
      <div className="match-art">
        <span className="match-ring ring-a" /><span className="match-ring ring-b" /><span className="match-ring ring-c" />
        <span className="match-heart">♡<i>♪</i></span>
        <span className="floating-heart heart-left">♥</span><span className="floating-heart heart-right">♥</span>
        <span className="match-mic"><Mic2 size={34} fill="currentColor" /></span>
      </div>
      <span className="eyebrow centered-eyebrow">SUARA BARU, CERITA BARU</span>
      <h1 className="match-title">Random Voice<br /><span>Match</span></h1>
      <p className="match-description">{status === "waiting" ? `Mencari pasangan... ${seconds}s` : status === "matched" ? "Match ditemukan!" : "Temukan teman baru untuk ngobrol santai secara acak."}</p>
      <div className="match-prefs"><button onClick={() => notify("Segera hadir")}>🇮🇩 Indonesia <ChevronDown size={14} /></button><button onClick={() => notify("Segera hadir")}>Semua topik <ChevronDown size={14} /></button></div>
      {status === "matched" && roomId ? (
        <button className="primary-button match-button" onClick={() => router.push(`/rooms/${roomId}`)}><Mic2 size={18} /> Buka Room</button>
      ) : status === "waiting" ? (
        <button className="primary-button match-button" onClick={() => void cancelMatch()}>Batal</button>
      ) : (
        <button className="primary-button match-button" onClick={() => void startMatch()}><Mic2 size={18} /> Mulai mencari</button>
      )}
      <p className="match-footnote"><ShieldCheck size={14} /> Tetap nyaman. Kamu bisa berhenti kapan saja.</p>
    </div>
  );
}
