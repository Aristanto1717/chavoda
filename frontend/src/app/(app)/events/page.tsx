"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { PageTitle } from "@/components/ui/PiTalkUI";
import { getEvents, type PiTalkEvent } from "@/lib/api";
import LoadingSkeleton from "@/components/ui/LoadingSkeleton";
import EmptyState from "@/components/ui/EmptyState";
import ErrorState from "@/components/ui/ErrorState";

function formatEventDate(value: string | unknown): string {
  if (typeof value !== "string") return "Tanggal belum tersedia";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Tanggal belum tersedia" : new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeStyle: "short" }).format(date);
}

export default function EventsPage() {
  const [events, setEvents] = useState<PiTalkEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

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

  return (
    <>
      <PageTitle eyebrow="KOMUNITAS PITALK" title="Event" subtitle="Ikuti acara dan aktivitas komunitas." />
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
