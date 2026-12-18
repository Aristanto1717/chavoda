"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { getEvent, type PiTalkEvent } from "@/lib/api";

export default function EventDetailPage() {
  const params = useParams<{ eventId: string }>();
  const [event, setEvent] = useState<PiTalkEvent | null>(null);

  useEffect(() => {
    void getEvent(params.eventId).then(setEvent).catch(() => setEvent(null));
  }, [params.eventId]);

  if (!event) return <div className="empty-state"><strong>Event tidak ditemukan</strong></div>;
  return (
    <article className="event-detail">
      <span className="event-detail-banner">{event.bannerEmoji}</span>
      <h1>{event.title}</h1>
      <p>{event.description}</p>
    </article>
  );
}
