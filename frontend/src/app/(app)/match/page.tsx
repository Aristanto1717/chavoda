"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Mic2, ShieldCheck } from "lucide-react";
import { useAppServices } from "@/components/layout/AppShell";
import { getMatchStatus, getMyUserProfile, getRoomToken, getServicesStatus, heartbeatRoom, joinMatch, leaveMatch, type MatchGenderPreference, type MatchStatus } from "@/lib/api";
import VoiceRoomClient from "@/components/voice/VoiceRoomClient";

export default function MatchPage() {
  const { notify } = useAppServices();
  const [status, setStatus] = useState<MatchStatus["status"]>("idle");
  const [roomId, setRoomId] = useState<string>();
  const [seconds, setSeconds] = useState(0);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const [livekitEnabled, setLivekitEnabled] = useState(false);
  const [voiceOpen, setVoiceOpen] = useState(false);
  const [voiceToken, setVoiceToken] = useState("");
  const [voiceUrl, setVoiceUrl] = useState("");
  const [voiceStub, setVoiceStub] = useState(false);
  const requestedTokenForRoom = useRef<string | null>(null);
  const matchedRef = useRef(false);
  const [genderPreference, setGenderPreference] = useState<MatchGenderPreference>("any");
  const [minimumAge, setMinimumAge] = useState("");
  const [maximumAge, setMaximumAge] = useState("");
  const [profileComplete, setProfileComplete] = useState(false);

  useEffect(() => {
    void getServicesStatus().then((status) => setLivekitEnabled(status.livekit.enabled)).catch(() => setLivekitEnabled(false));
    void getMyUserProfile().then((profile) => {
      setGenderPreference(profile.genderPreference ?? "any");
      setMinimumAge(profile.ageRangePreference ? String(profile.ageRangePreference.min) : "");
      setMaximumAge(profile.ageRangePreference ? String(profile.ageRangePreference.max) : "");
      setProfileComplete(profile.gender !== null && profile.birthYear !== null);
    }).catch(() => setProfileComplete(false));
    return () => { if (timerRef.current) clearInterval(timerRef.current); };
  }, []);

  async function pollStatus() {
    try {
      const result = await getMatchStatus();
      setStatus(result.status);
      matchedRef.current = result.status === "matched";
      if (result.status !== "waiting" && timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
      if (result.roomId) {
        setRoomId(result.roomId);
        if (requestedTokenForRoom.current !== result.roomId) {
          requestedTokenForRoom.current = result.roomId;
          void getRoomToken(result.roomId).then((token) => {
            if (token.stub || !token.token || !token.url) {
              setVoiceStub(true);
            } else {
              setVoiceToken(token.token);
              setVoiceUrl(token.url);
            }
          }).catch(() => setVoiceStub(true));
        }
      }
    } catch {
      notify("Status match belum dapat dimuat");
    }
  }

  async function startMatch() {
    if (!livekitEnabled) {
      notify("Segera hadir");
      return;
    }
    const minAge = minimumAge ? Number(minimumAge) : undefined;
    const maxAge = maximumAge ? Number(maximumAge) : undefined;
    if ((minAge === undefined) !== (maxAge === undefined) || (minAge !== undefined && maxAge !== undefined && minAge > maxAge)) {
      notify("Isi rentang umur dengan benar");
      return;
    }
    setVoiceToken("");
    setVoiceUrl("");
    setVoiceStub(false);
    requestedTokenForRoom.current = null;
    matchedRef.current = false;
    try {
      const initial = await joinMatch({
        genderPreference,
        ageRange: minAge !== undefined && maxAge !== undefined ? { min: minAge, max: maxAge } : null,
      });
      setStatus(initial.status);
      matchedRef.current = initial.status === "matched";
      if (initial.roomId) {
        setRoomId(initial.roomId);
        requestedTokenForRoom.current = initial.roomId;
        void getRoomToken(initial.roomId).then((token) => {
          if (!token.stub && token.token && token.url) {
            setVoiceToken(token.token);
            setVoiceUrl(token.url);
          } else {
            setVoiceStub(true);
          }
        }).catch(() => setVoiceStub(true));
      }
      setSeconds(0);
      if (timerRef.current) clearInterval(timerRef.current);
      if (initial.status === "waiting") {
        timerRef.current = setInterval(() => {
          setSeconds((value) => {
            const next = value + 2;
            if (next >= 60 && !matchedRef.current) {
              if (timerRef.current) clearInterval(timerRef.current);
              timerRef.current = null;
              void leaveMatch().catch(() => notify("Keluar dari antrean belum tersinkron"));
              setStatus("idle");
              notify("Tidak ditemukan pasangan");
            }
            return next;
          });
          void pollStatus();
        }, 2000);
      }
    } catch (error) {
      notify(error instanceof Error ? error.message : "Gagal mulai match");
    }
  }

  async function cancelMatch() {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    try {
      await leaveMatch();
    } catch {
      notify("Keluar dari match belum tersinkron ke server");
      return;
    }
    setStatus("idle");
    matchedRef.current = false;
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
      {!profileComplete && <p className="profile-completion-note">Lengkapi profil untuk filter match lebih akurat.</p>}
      {status !== "waiting" && status !== "matched" && <div className="match-filter-controls">
        <label><span>Preferensi gender</span><select value={genderPreference} onChange={(event) => setGenderPreference(event.target.value as MatchGenderPreference)}><option value="any">Siapa saja</option><option value="male">Pria</option><option value="female">Wanita</option></select></label>
        <div className="gift-form-row">
          <label className="gift-field"><span>Umur minimal</span><input type="number" min="13" max="100" value={minimumAge} onChange={(event) => setMinimumAge(event.target.value)} /></label>
          <label className="gift-field"><span>Umur maksimal</span><input type="number" min="13" max="100" value={maximumAge} onChange={(event) => setMaximumAge(event.target.value)} /></label>
        </div>
      </div>}
      {status === "matched" && roomId ? (
        voiceStub ? (
          <button className="primary-button match-button" onClick={() => notify("Segera hadir")}><Mic2 size={18} /> Segera hadir</button>
        ) : voiceToken && voiceUrl ? (
          <button className="primary-button match-button" onClick={() => setVoiceOpen(true)}><Mic2 size={18} /> Gabung Panggilan</button>
        ) : (
          <button className="primary-button match-button" disabled>Memuat suara...</button>
        )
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
