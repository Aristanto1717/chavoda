"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Mic2, ShieldCheck } from "lucide-react";
import { useAppServices } from "@/components/layout/AppShell";
import { getMatchStatus, getMyUserProfile, getRoomToken, heartbeatRoom, joinMatch, leaveMatch, type MatchGenderPreference, type MatchStatus } from "@/lib/api";
import VoiceRoomClient from "@/components/voice/VoiceRoomClient";

export default function MatchPage() {
  const { notify } = useAppServices();
  const [status, setStatus] = useState<MatchStatus["status"]>("idle");
  const [roomId, setRoomId] = useState<string>();
  const [seconds, setSeconds] = useState(0);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const pollingStartedAtRef = useRef<number | null>(null);
  const pollGenerationRef = useRef(0);
  const pollInFlightRef = useRef(false);
  const [voiceOpen, setVoiceOpen] = useState(false);
  const [voiceToken, setVoiceToken] = useState("");
  const [voiceUrl, setVoiceUrl] = useState("");
  const [voiceStub, setVoiceStub] = useState(false);
  const requestedTokenForRoom = useRef<string | null>(null);
  const [genderPreference, setGenderPreference] = useState<MatchGenderPreference>("any");
  const [minimumAge, setMinimumAge] = useState("");
  const [maximumAge, setMaximumAge] = useState("");
  const [profileIncomplete, setProfileIncomplete] = useState(false);

  useEffect(() => {
    void getMyUserProfile().then((profile) => {
      setGenderPreference(profile.genderPreference ?? "any");
      setMinimumAge(profile.ageRangePreference ? String(profile.ageRangePreference.min) : "");
      setMaximumAge(profile.ageRangePreference ? String(profile.ageRangePreference.max) : "");
      setProfileIncomplete(profile.gender === null || profile.birthYear === null);
    }).catch(() => setProfileIncomplete(true));
    return () => {
      pollGenerationRef.current += 1;
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, []);

  async function loadVoiceToken(targetRoomId: string) {
    if (requestedTokenForRoom.current === targetRoomId) return;
    requestedTokenForRoom.current = targetRoomId;
    try {
      const token = await getRoomToken(targetRoomId);
      if (token.stub || !token.token || !token.url) {
        setVoiceStub(true);
      } else {
        setVoiceToken(token.token);
        setVoiceUrl(token.url);
      }
    } catch {
      setVoiceStub(true);
    }
  }

  function stopPolling() {
    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = null;
    pollingStartedAtRef.current = null;
  }

  async function pollStatus(generation: number) {
    if (pollInFlightRef.current || generation !== pollGenerationRef.current) return;
    pollInFlightRef.current = true;
    try {
      const result = await getMatchStatus();
      if (generation !== pollGenerationRef.current) return;
      if (typeof result.profileIncomplete === "boolean") setProfileIncomplete(result.profileIncomplete);
      setStatus(result.status);
      if (result.status !== "waiting") stopPolling();
      if (result.roomId) {
        setRoomId(result.roomId);
        void loadVoiceToken(result.roomId);
      }
    } catch {
      if (generation === pollGenerationRef.current) notify("Status match belum dapat dimuat");
    } finally {
      pollInFlightRef.current = false;
    }
  }

  async function expireMatch(generation: number) {
    if (generation !== pollGenerationRef.current) return;
    pollGenerationRef.current += 1;
    stopPolling();
    setStatus("idle");
    setRoomId(undefined);
    setSeconds(0);
    notify("Tidak ditemukan pasangan");
    try {
      await leaveMatch();
    } catch {
      notify("Keluar dari antrean belum tersinkron");
    }
  }

  async function startMatch() {
    const minAge = minimumAge ? Number(minimumAge) : undefined;
    const maxAge = maximumAge ? Number(maximumAge) : undefined;
    const invalidAge = (minAge === undefined) !== (maxAge === undefined)
      || (minAge !== undefined && (!Number.isInteger(minAge) || minAge < 13 || minAge > 100))
      || (maxAge !== undefined && (!Number.isInteger(maxAge) || maxAge < 13 || maxAge > 100))
      || (minAge !== undefined && maxAge !== undefined && minAge > maxAge);
    if (invalidAge) {
      notify("Isi rentang umur dengan benar");
      return;
    }
    stopPolling();
    setVoiceToken("");
    setVoiceUrl("");
    setVoiceStub(false);
    requestedTokenForRoom.current = null;
    try {
      const initial = await joinMatch({
        genderPreference,
        ageRange: minAge !== undefined && maxAge !== undefined ? { min: minAge, max: maxAge } : null,
      });
      if (typeof initial.profileIncomplete === "boolean") setProfileIncomplete(initial.profileIncomplete);
      setStatus(initial.status);
      if (initial.roomId) {
        setRoomId(initial.roomId);
        void loadVoiceToken(initial.roomId);
      }
      setSeconds(0);
      if (initial.status === "waiting") {
        const generation = ++pollGenerationRef.current;
        pollingStartedAtRef.current = Date.now();
        timerRef.current = setInterval(() => {
          if (document.visibilityState !== "visible") return;
          const startedAt = pollingStartedAtRef.current;
          if (startedAt === null) return;
          const elapsed = Date.now() - startedAt;
          setSeconds(Math.min(60, Math.floor(elapsed / 1000)));
          if (elapsed >= 60_000) {
            void expireMatch(generation);
            return;
          }
          void pollStatus(generation);
        }, 2000);
      }
    } catch (error) {
      notify(error instanceof Error ? error.message : "Gagal mulai match");
    }
  }

  async function cancelMatch() {
    pollGenerationRef.current += 1;
    stopPolling();
    try {
      await leaveMatch();
    } catch {
      notify("Keluar dari match belum tersinkron ke server");
      return;
    }
    setStatus("idle");
    setRoomId(undefined);
    setSeconds(0);
    setVoiceToken("");
    setVoiceUrl("");
    setVoiceStub(false);
  }

  useEffect(() => {
    if (status !== "matched" || !roomId) return;
    const timer = window.setInterval(() => {
      void heartbeatRoom(roomId).catch(() => notify("Aktivitas match belum dapat dicatat"));
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [roomId, status, notify]);

  async function handleVoiceLeave() {
    setVoiceOpen(false);
    await cancelMatch();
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
      {profileIncomplete && <p className="profile-completion-note"><Link href="/profile">Lengkapi profil (gender &amp; tahun lahir) agar filter match lebih akurat</Link></p>}
      {status !== "waiting" && status !== "matched" && <div className="match-filter-controls">
        <label><span>Preferensi gender</span><select value={genderPreference} onChange={(event) => setGenderPreference(event.target.value as MatchGenderPreference)}><option value="any">Siapa saja</option><option value="male">Pria</option><option value="female">Wanita</option></select></label>
        <div className="gift-form-row">
          <label className="gift-field"><span>Umur minimal</span><input type="number" min="13" max="100" value={minimumAge} onChange={(event) => setMinimumAge(event.target.value)} /></label>
          <label className="gift-field"><span>Umur maksimal</span><input type="number" min="13" max="100" value={maximumAge} onChange={(event) => setMaximumAge(event.target.value)} /></label>
        </div>
      </div>}
      {status === "matched" && roomId ? (
        <>
          <Link className="primary-button match-button" href={`/rooms/${encodeURIComponent(roomId)}`}>Buka Room</Link>
          {voiceStub ? (
            <button className="primary-button match-button" onClick={() => notify("Segera hadir")}><Mic2 size={18} /> Fitur voice</button>
          ) : voiceToken && voiceUrl ? (
            <button className="primary-button match-button" onClick={() => setVoiceOpen(true)}><Mic2 size={18} /> Gabung Panggilan</button>
          ) : (
            <button className="primary-button match-button" disabled>Memuat suara...</button>
          )}
        </>
      ) : status === "waiting" ? (
        <button className="primary-button match-button" onClick={() => void cancelMatch()}>Batal</button>
      ) : (
        <button className="primary-button match-button" onClick={() => void startMatch()}><Mic2 size={18} /> Mulai mencari</button>
      )}
      <p className="match-footnote"><ShieldCheck size={14} /> Tetap nyaman. Kamu bisa berhenti kapan saja.</p>
      {voiceOpen && voiceToken && voiceUrl && (
        <div className="voice-room-overlay" role="dialog" aria-modal="true" aria-label="Panggilan LiveKit random match">
          <VoiceRoomClient
            token={voiceToken}
            url={voiceUrl}
            roomName="Random Match"
            onLeave={() => void handleVoiceLeave()}
          />
        </div>
      )}
    </div>
  );
}
