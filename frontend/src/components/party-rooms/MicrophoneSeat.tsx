import { Armchair, Crown, LockKeyhole, Mic, MicOff, Plus, Unlock, UserRoundX } from "lucide-react";
import type { PartyRoomMember, PartyRoomSeat } from "@/lib/api";
import AvatarInitial from "@/components/ui/AvatarInitial";

interface MicrophoneSeatProps {
  seat: PartyRoomSeat;
  hostId: string;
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

export default function MicrophoneSeat({
  seat,
  hostId,
  members,
  currentUid,
  canModerate,
  canRequestMic,
  requestPending,
  busy,
  onRequestMic,
  onTakeSeat,
  onMute,
  onKick,
  onLock,
  onViewProfile
}: MicrophoneSeatProps) {
  const member = seat.userId ? members.find((item) => item.uid === seat.userId) : undefined;
  const isHost = seat.seatNumber === 1;
  const isOccupied = seat.status === "occupied";
  const isLocked = seat.locked ?? seat.status === "locked";
  const canKick = Boolean(
    (seat.canKick ?? canModerate)
    && seat.userId
    && seat.userId !== hostId
    && seat.userId !== currentUid
  );
  const canMute = Boolean(
    (seat.canMute ?? canModerate)
    && isOccupied
    && seat.userId
    && seat.userId !== hostId
    && seat.userId !== currentUid
  );
  const canViewProfile = Boolean(isOccupied && seat.userId);
  const canLock = seat.canLock ?? (canModerate && !isHost);
  const canTake = seat.canTake === true;
  const label = isHost ? "Host" : isOccupied ? (isLocked ? "Speaker · Terkunci" : "Speaker") : isLocked ? "Terkunci" : "Kosong";
  const name = isOccupied
    ? seat.userName || member?.userName || seat.userId || "Speaker"
    : isLocked ? "Terkunci" : "Kosong";

  return (
    <article
      className={`microphone-seat microphone-seat-${seat.status}`}
      aria-label={`Kursi ${seat.seatNumber}: ${name}`}
      role={canViewProfile ? (canModerate ? "group" : "button") : undefined}
      tabIndex={canViewProfile ? 0 : undefined}
      onClick={canViewProfile ? () => onViewProfile({
        uid: seat.userId!,
        name,
        role: member?.role ?? "speaker",
        seatNumber: seat.seatNumber
      }) : undefined}
      onKeyDown={canViewProfile ? (event) => {
        if (event.target === event.currentTarget && (event.key === "Enter" || event.key === " ")) {
          event.preventDefault();
          onViewProfile({
            uid: seat.userId!,
            name,
            role: member?.role ?? "speaker",
            seatNumber: seat.seatNumber
          });
        }
      } : undefined}
    >
      <span className="microphone-seat-number">{seat.seatNumber}</span>
      <div className="microphone-seat-avatar">
        {isOccupied ? (
          <>
            <AvatarInitial name={name} className="microphone-seat-avatar-image" />
            <span className="microphone-seat-mic" aria-label={seat.micEnabled ? "Mikrofon aktif" : "Mikrofon mati"}>
              {seat.micEnabled ? <Mic size={12} /> : <MicOff size={12} />}
              {!seat.micEnabled && <span className="microphone-seat-muted-badge">Muted</span>}
            </span>
          </>
        ) : isLocked ? <LockKeyhole size={19} /> : <Armchair size={24} />}
        {isOccupied && isLocked && <span className="microphone-seat-lock-indicator" aria-label="Kursi terkunci"><LockKeyhole size={10} /></span>}
      </div>
      <strong title={name}>{name}</strong>
      <span className="microphone-seat-role">
        {isHost && <Crown size={11} />}
        {label}
      </span>
      {isOccupied && (canMute || canKick) && (
        <div className="microphone-seat-actions">
          {canMute && <button
            type="button"
            disabled={busy}
            aria-label={`${seat.micEnabled ? "Mute" : "Unmute"} kursi ${seat.seatNumber}`}
            onClick={(event) => {
              event.stopPropagation();
              onMute(seat.seatNumber, seat.micEnabled);
            }}
          >{seat.micEnabled ? <MicOff size={13} /> : <Mic size={13} />}</button>}
          {canKick && seat.userId && (
            <button type="button" disabled={busy} aria-label={`Keluarkan ${name}`} onClick={(event) => {
              event.stopPropagation();
              onKick(seat.userId!);
            }}>
              <UserRoundX size={13} />
            </button>
          )}
        </div>
      )}
      {canLock && !isHost && (
        <button
          type="button"
          className="microphone-seat-lock"
          disabled={busy}
          aria-label={`${isLocked ? "Buka" : "Kunci"} kursi ${seat.seatNumber}`}
          onClick={(event) => {
            event.stopPropagation();
            onLock(seat.seatNumber, !isLocked);
          }}
        >{isLocked ? <Unlock size={13} /> : <LockKeyhole size={13} />}</button>
      )}
      {!isOccupied && seat.status === "empty" && (canTake || canRequestMic) && (
        <button
          type="button"
          className={`microphone-seat-request${canTake ? " microphone-seat-join" : ""}`}
          disabled={busy || (!canTake && (!canRequestMic || requestPending))}
          aria-label={canTake ? `Ambil kursi ${seat.seatNumber}` : requestPending ? "Permintaan mic sedang antre" : `Minta kursi ${seat.seatNumber}`}
          title={canTake ? "Ambil kursi mikrofon" : canRequestMic ? "Minta mic" : "Hanya listener dapat meminta mic"}
          onClick={() => canTake ? onTakeSeat(seat.seatNumber) : onRequestMic()}
        >
          {canTake ? "Join" : requestPending ? "Menunggu" : <><Plus size={13} /> Minta mic</>}
        </button>
      )}
    </article>
  );
}
