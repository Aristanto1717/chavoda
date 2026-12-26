"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { PageTitle } from "@/components/ui/ChavodaUI";
import { createEvent, getEvents, getMyProfile, type ChavodaEvent } from "@/lib/api";
import LoadingSkeleton from "@/components/ui/LoadingSkeleton";
import EmptyState from "@/components/ui/EmptyState";
import ErrorState from "@/components/ui/ErrorState";

function formatEventDate(value: string | unknown): string {
  if (typeof value !== "string") return "Tanggal belum tersedia";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Tanggal belum tersedia" : new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeStyle: "short" }).format(date);
}

export default function EventsPage() {
  const [events, setEvents] = useState<ChavodaEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [startAt, setStartAt] = useState("");
  const [endAt, setEndAt] = useState("");
  const [bannerEmoji, setBannerEmoji] = useState("🎉");
  const [capacity, setCapacity] = useState("");

  async function refreshEvents() {
    setLoading(true);
    setError(null);
    try { setEvents(await getEvents()); } catch { setError("Event belum dapat dimuat."); } finally { setLoading(false); }
  }

  useEffect(() => {
    void getEvents()
      .then(setEvents)
      .catch(() => setError("Event belum dapat dimuat."))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    void getMyProfile()
      .then((profile) => setIsAdmin(profile.user.role === "admin"))
      .catch(() => setIsAdmin(false));
  }, []);

  async function handleCreateEvent(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    try {
      await createEvent({
        title: title.trim(),
        description: description.trim(),
        startAt: new Date(startAt).toISOString(),
        endAt: new Date(endAt).toISOString(),
        bannerEmoji: bannerEmoji.trim(),
        isActive: true,
        capacity: capacity.trim() ? Number(capacity) : null,
      });
      setCreateOpen(false);
      setTitle("");
      setDescription("");
      setStartAt("");
      setEndAt("");
      setBannerEmoji("🎉");
      setCapacity("");
      await refreshEvents();
    } catch (createError) {
      setError(createError instanceof Error ? createError.message : "Event belum dapat dibuat.");
    }
  }

  return (
    <>
      <PageTitle eyebrow="KOMUNITAS CHAVODA" title="Event" subtitle="Ikuti acara dan aktivitas komunitas." />
      {isAdmin && <button type="button" className="primary-button" onClick={() => setCreateOpen(true)}>Buat Event</button>}
      {createOpen && (
        <div className="room-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setCreateOpen(false); }}>
          <form className="room-modal" role="dialog" aria-modal="true" onSubmit={handleCreateEvent}>
            <strong>Buat event baru</strong>
            <label><span>Judul</span><input required maxLength={100} value={title} onChange={(event) => setTitle(event.target.value)} /></label>
            <label><span>Deskripsi</span><textarea required maxLength={500} value={description} onChange={(event) => setDescription(event.target.value)} /></label>
            <label><span>Mulai</span><input required type="datetime-local" value={startAt} onChange={(event) => setStartAt(event.target.value)} /></label>
            <label><span>Selesai</span><input required type="datetime-local" value={endAt} onChange={(event) => setEndAt(event.target.value)} /></label>
            <label><span>Emoji</span><input required maxLength={16} value={bannerEmoji} onChange={(event) => setBannerEmoji(event.target.value)} /></label>
            <label><span>Kapasitas (opsional)</span><input type="number" min="1" max="10000" value={capacity} onChange={(event) => setCapacity(event.target.value)} /></label>
            <button type="submit" className="primary-button">Simpan Event</button>
            <button type="button" className="room-modal-close" onClick={() => setCreateOpen(false)} aria-label="Tutup formulir event">×</button>
          </form>
        </div>
      )}
      {loading ? <LoadingSkeleton variant="card" count={4} /> : error ? <ErrorState message={error} onRetry={() => void refreshEvents()} /> : events.length === 0 ? <EmptyState title="Belum ada event" description="Event mendatang akan muncul di sini." /> : (
        <div className="event-list">
          {events.map((event) => (
            <Link className="event-card" href={`/events/${event.id}`} key={event.id}>
              <span className="event-banner">{event.bannerEmoji}</span>
              <span><strong>{event.title}</strong><small>{formatEventDate(event.startAt)}</small><p>{event.description}</p></span>
            </Link>
          ))}
        </div>
      )}
    </>
  );
}
