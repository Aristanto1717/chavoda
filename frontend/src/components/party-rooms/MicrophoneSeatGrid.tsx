import { Mic2 } from "lucide-react";
import type { PartyRoom, PartyRoomMember, PartyRoomSeat } from "@/lib/api";
import MicrophoneSeat from "./MicrophoneSeat";

interface MicrophoneSeatGridProps {
  room: PartyRoom;
  seats: PartyRoomSeat[];
  members: PartyRoomMember[];
  currentUid?: string;
  canModerate: boolean;
  canRequestMic: boolean;
  requestPending: boolean;
  busy: boolean;
  onRequestMic: () => void;
  onTakeSeat: (seatNumber: number) => void;
  onMute: (seatNumber: number, muted: boolean) => void;
  onKick: (uid: string) => void;
  onLock: (seatNumber: number, locked: boolean) => void;
  onViewProfile: (profile: { uid: string; name: string; role: string; seatNumber: number }) => void;
}

export default function MicrophoneSeatGrid(props: MicrophoneSeatGridProps) {
  const { room, ...seatProps } = props;
  const seats = Array.from({ length: 10 }, (_, index): PartyRoomSeat =>
    seatProps.seats.find((seat) => seat.seatNumber === index + 1) ?? {
      seatNumber: index + 1,
      status: "empty",
      micEnabled: false
    }
  );
  const speakerCount = seats.filter((seat) => seat.status === "occupied").length;

  return (
    <section className="room-ui-seats" aria-labelledby="room-ui-seats-title">
      <div className="room-ui-section-title">
        <h2 id="room-ui-seats-title"><Mic2 size={17} /> Kursi Mikrofon</h2>
        <span>{speakerCount}/10 speaker</span>
      </div>
      <div className="microphone-seat-grid">
        {seats.map((seat) => (
          <MicrophoneSeat
            {...seatProps}
            hostId={room.hostId}
            seat={seat}
            key={seat.seatNumber}
          />
        ))}
      </div>
    </section>
  );
}
