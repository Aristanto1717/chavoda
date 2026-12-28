"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useParams } from "next/navigation";
import { checkInEvent, getEvent, getEventParticipants, getMyProfile, joinEvent, leaveEvent, updateEvent, type EventParticipantsResponse, type ChavodaEvent } from "@/lib/api";

export default function EventDetailPage() {
  const params = useParams<{ eventId: string }>();
  const [event, setEvent] = useState<ChavodaEvent | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [startAt, setStartAt] = useState("");
  const [endAt, setEndAt] = useState("");
  const [bannerEmoji, setBannerEmoji] = useState("");
  const [capacity, setCapacity] = useState("");
  const [participants, setParticipants] = useState<EventParticipantsResponse>({ count: 0, joined: false, participants: [] });
  const [joined, setJoined] = useState(false);
  const [joining, setJoining] = useState(false);
  const [checkedIn, setCheckedIn] = useState(false);
  const [loadingParticipants, setLoadingParticipants] = useState(false);

  useEffect(() => {
    void getEvent(params.eventId)
      .then((result) => {
        setEvent(result);
        setTitle(result.title);
        setDescription(result.description);
        setStartAt(typeof result.startAt === "string" ? result.startAt.slice(0, 16) : "");
        setEndAt(typeof result.endAt === "string" ? result.endAt.slice(0, 16) : "");
        setBannerEmoji(result.bannerEmoji);
        setCapacity(typeof result.capacity === "number" ? String(result.capacity) : "");
      })
      .catch(() => setEvent(null));
    void getMyProfile()
      .then((profile) => setIsAdmin(profile.user.role === "admin"))
      .catch(() => setIsAdmin(false));
    void getEventParticipants(params.eventId)
      .then((result) => {
        setParticipants(result);
        setJoined(result.joined);
        setCheckedIn(result.checkedIn === true);
      })
      .catch(() => setParticipants({ count: 0, joined: false, participants: [] }));
  }, [params.eventId]);

  async function handleJoin() {
    if (joining) return;
    setJoining(true);
    try {
      await joinEvent(params.eventId);
      setJoined(true);
      const result = await getEventParticipants(params.eventId);
      setParticipants(result);
    } finally {
      setJoining(false);
    }
  }

  async function handleLeave() {
    if (joining) return;
    setJoining(true);
    try {
      await leaveEvent(params.eventId);
      setJoined(false);
      const result = await getEventParticipants(params.eventId);
      setParticipants(result);
    } finally {
      setJoining(false);
    }
  }

  async function handleCheckIn() {
    if (joining || !joined) return;
    setJoining(true);
    try {
      await checkInEvent(params.eventId);
      setCheckedIn(true);
      const result = await getEventParticipants(params.eventId);
      setParticipants(result);
    } finally {
      setJoining(false);
    }
  }

  async function loadMoreParticipants() {
    if (!participants.nextCursor || loadingParticipants) return;
    setLoadingParticipants(true);
    try {
      const result = await getEventParticipants(params.eventId, participants.nextCursor);
      setParticipants((current) => ({
        ...result,
        participants: [...current.participants, ...result.participants]
      }));
    } finally {
      setLoadingParticipants(false);
    }
  }

  async function handleUpdate(eventForm: FormEvent<HTMLFormElement>) {
    eventForm.preventDefault();
    if (!event) return;
    await updateEvent(event.id, {
      title: title.trim(),
      description: description.trim(),
      startAt: new Date(startAt).toISOString(),
      endAt: new Date(endAt).toISOString(),
      bannerEmoji: bannerEmoji.trim(),
      isActive: event.isActive,
      capacity: capacity.trim() ? Number(capacity) : null,
    });
    setEvent({
      ...event,
      title: title.trim(),
      description: description.trim(),
      startAt: new Date(startAt).toISOString(),
      endAt: new Date(endAt).toISOString(),
      bannerEmoji: bannerEmoji.trim(),
      capacity: capacity.trim() ? Number(capacity) : null,
    });
    setEditing(false);
  }

  if (!event) return <div className="empty-state"><strong>Event tidak ditemukan</strong></div>;
  return (
    <article className="event-detail">
      <span className="event-detail-banner">{event.bannerEmoji}</span>
      <h1>{event.title}</h1>
      <p>{event.description}</p>
      {typeof event.startAt === "string" && typeof event.endAt === "string" && (
        <p>{new Date(event.startAt).toLocaleString("id-ID")} - {new Date(event.endAt).toLocaleString("id-ID")}</p>
      )}
      <button type="button" className="primary-button" disabled={joined || joining} onClick={() => void handleJoin()}>
        {joined ? "Sudah ikut" : joining ? "Mendaftar..." : "Ikut Sekarang"}
      </button>
      {joined && (
        <button type="button" className="room-leave-button" disabled={joining} onClick={() => void handleLeave()}>
          Batal Ikut
        </button>
      )}
      {joined && (
        <button type="button" className="primary-button" disabled={checkedIn || joining} onClick={() => void handleCheckIn()}>
          {checkedIn ? "Sudah check-in" : "Check-in Event"}
        </button>
      )}
      <p>{participants.count} peserta</p>
      {typeof event.capacity === "number" && <p>Kapasitas: {participants.count}/{event.capacity}</p>}
      {participants.participants.length > 0 && (
        <div className="leader-list">
          {participants.participants.map((participant) => (
            <div className="leader-row" key={participant.uid}>
              <span className="profile-avatar avatar-sm avatar-fallback">{participant.displayName.charAt(0).toUpperCase()}</span>
              <strong>{participant.displayName}</strong>
              {participant.checkedIn && <span>Sudah check-in</span>}
            </div>
          ))}
          {participants.nextCursor && (
            <button type="button" className="room-leave-button" disabled={loadingParticipants} onClick={() => void loadMoreParticipants()}>
              {loadingParticipants ? "Memuat..." : "Muatan peserta berikutnya"}
            </button>
          )}
        </div>
      )}
      {isAdmin && <button type="button" className="primary-button" onClick={() => setEditing(true)}>Edit Event</button>}
      {editing && (
        <form className="pi-topup-form" onSubmit={handleUpdate}>
          <label><span>Judul</span><input required maxLength={100} value={title} onChange={(event) => setTitle(event.target.value)} /></label>
          <label><span>Deskripsi</span><textarea required maxLength={500} value={description} onChange={(event) => setDescription(event.target.value)} /></label>
          <label><span>Mulai</span><input required type="datetime-local" value={startAt} onChange={(event) => setStartAt(event.target.value)} /></label>
          <label><span>Selesai</span><input required type="datetime-local" value={endAt} onChange={(event) => setEndAt(event.target.value)} /></label>
          <label><span>Emoji</span><input required maxLength={16} value={bannerEmoji} onChange={(event) => setBannerEmoji(event.target.value)} /></label>
          <label><span>Kapasitas (opsional)</span><input type="number" min="1" max="10000" value={capacity} onChange={(event) => setCapacity(event.target.value)} /></label>
          <button type="submit" className="primary-button">Simpan Perubahan</button>
          <button type="button" className="room-leave-button" onClick={() => setEditing(false)}>Batal</button>
        </form>
      )}
    </article>
  );
}
