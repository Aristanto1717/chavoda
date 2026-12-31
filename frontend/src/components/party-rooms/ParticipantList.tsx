import { Crown, Users } from "lucide-react";
import type { PartyMicRequest, PartyRoom, PartyRoomMember, PartyRoomSeat } from "@/lib/api";

interface ParticipantListProps {
  room: PartyRoom;
  members: PartyRoomMember[];
  seats: PartyRoomSeat[];
  micRequests: PartyMicRequest[];
  currentUid?: string;
  canModerate: boolean;
  busy: boolean;
  onMute: (seatNumber: number, muted: boolean) => void;
  onKick: (uid: string) => void;
  onApprove: (uid: string) => void;
  onReject: (uid: string) => void;
}

interface Participant {
  uid: string;
  name: string;
  role: "Host" | "Speaker" | "Listener" | "Tamu" | "Moderator";
  actingHost?: boolean;
  seatNumber?: number;
  micEnabled?: boolean;
}

function initials(name: string): string {
  return name.trim().slice(0, 1).toUpperCase() || "?";
}

export default function ParticipantList({
  room,
  members,
  seats,
  micRequests,
  currentUid,
  canModerate,
  busy,
  onMute,
  onKick,
  onApprove,
  onReject
}: ParticipantListProps) {
  const occupiedSeats = seats.filter((seat) => seat.status === "occupied" && seat.userId);
  const seatedUids = new Set(occupiedSeats.map((seat) => seat.userId));
  const hostMember = members.find((member) => member.uid === room.hostId);
  const host: Participant = { uid: room.hostId, name: room.hostName, role: "Host" };
  const speakers: Participant[] = occupiedSeats
    .filter((seat) => seat.userId !== room.hostId)
    .map((seat) => {
      const member = members.find((item) => item.uid === seat.userId);
      return {
        uid: seat.userId!,
        name: seat.userName || member?.userName || seat.userId!,
        role: member?.role === "moderator" ? "Moderator" : "Speaker",
        seatNumber: seat.seatNumber,
        micEnabled: seat.micEnabled
      };
    });
  const listeners: Participant[] = members
    .filter((member) => member.uid !== room.hostId && !seatedUids.has(member.uid))
    .map((member) => ({
      uid: member.uid,
      name: member.userName || member.uid,
      role: member.role === "moderator" ? "Moderator" : "Tamu",
      actingHost: member.actingHost
    }));
  const mayKick = (participant: Participant) =>
    canModerate
    && participant.uid !== currentUid
    && participant.uid !== room.hostId;

  function renderParticipant(participant: Participant) {
    return (
      <div className="room-participant-row" key={participant.uid}>
        <span className="room-participant-avatar">{initials(participant.name)}</span>
        {participant.role !== "Host" && <span className="room-participant-online" aria-hidden="true" />}
        {participant.role === "Host" && <Crown className="room-participant-crown" size={15} />}
        <span className="room-participant-name" title={participant.name}>
          {participant.uid === currentUid ? "Kamu" : participant.name}
        </span>
        <span className={`room-participant-role room-participant-role-${participant.role.toLowerCase()}`}>
          {participant.actingHost ? "Host sementara" : participant.role}
        </span>
        {canModerate && (participant.role === "Speaker" || participant.role === "Moderator") && participant.seatNumber !== undefined && participant.uid !== currentUid && (
          <button
            type="button"
            className="room-participant-kick"
            disabled={busy}
            aria-label={`${participant.micEnabled ? "Matikan" : "Nyalakan"} speaker ${participant.name}`}
            onClick={() => onMute(participant.seatNumber!, participant.micEnabled === true)}
          >{participant.micEnabled ? "Mute" : "Unmute"}</button>
        )}
        {mayKick(participant) && (
          <button
            type="button"
            className="room-participant-kick"
            disabled={busy}
            onClick={() => onKick(participant.uid)}
          >Kick</button>
        )}
      </div>
    );
  }

  return (
    <section className="room-ui-participants" aria-labelledby="room-ui-participants-title">
      <div className="room-ui-section-title">
        <h2 id="room-ui-participants-title"><Users size={17} /> Daftar Peserta</h2>
        <span>{listeners.length} pendengar</span>
      </div>
      <div className="room-participant-groups">
        <div className="room-participant-group">
          <h3>Host</h3>
          {hostMember?.role === "host" ? renderParticipant(host) : <p>Host sedang tidak berada di room.</p>}
        </div>
        <div className="room-participant-group">
          <h3>Speaker ({speakers.length})</h3>
          {speakers.length ? speakers.map(renderParticipant) : <p>Belum ada speaker lain.</p>}
        </div>
        <div className="room-participant-group">
          <h3>Listener ({listeners.length})</h3>
          {listeners.length ? listeners.map(renderParticipant) : <p>Belum ada pendengar.</p>}
        </div>
      </div>
      {canModerate && micRequests.length > 0 && (
        <div className="room-mic-requests">
          <h3>Permintaan Angkat Tangan ({micRequests.length})</h3>
          {micRequests.map((request) => (
            <div className="room-mic-request-row" key={request.uid}>
              <span>{request.userName}</span>
              <button type="button" disabled={busy} onClick={() => onApprove(request.uid)}>Setujui</button>
              <button type="button" disabled={busy} onClick={() => onReject(request.uid)}>Tolak</button>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
