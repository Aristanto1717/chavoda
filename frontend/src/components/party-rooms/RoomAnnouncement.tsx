import { Crown, Megaphone } from "lucide-react";

interface RoomAnnouncementProps {
  hostName: string;
  welcomeMessage?: string;
  announcement?: string;
}

export default function RoomAnnouncement({
  hostName,
  welcomeMessage,
  announcement
}: RoomAnnouncementProps) {
  return (
    <section className="room-ui-announcement" id="room-ui-announcement" aria-label="Info room">
      <div className="room-ui-host-label"><Crown size={15} /> Host: {hostName}</div>
      {announcement ? (
        <p><Megaphone size={14} /> {announcement}</p>
      ) : welcomeMessage ? (
        <p>{welcomeMessage}</p>
      ) : (
        <p className="room-ui-announcement-empty">Belum ada pengumuman dari host.</p>
      )}
    </section>
  );
}
