"use client";

import { Gift, Hand, LogOut, Mic, MicOff, MoreHorizontal, Smile } from "lucide-react";
import type { ReactNode } from "react";

interface RoomControlsProps {
  isMember: boolean;
  isLive: boolean;
  canUseMic: boolean;
  micEnabled: boolean;
  canModerate: boolean;
  canRaiseHand: boolean;
  canTakeSeat: boolean;
  requestPending: boolean;
  busy: boolean;
  moreOpen: boolean;
  muteOpen: boolean;
  muteContent: ReactNode;
  onToggleMore: () => void;
  onToggleMute: () => void;
  onToggleMic: () => void;
  onRaiseHand: () => void;
  onOpenGifts: () => void;
  onReaction: () => void;
  onLeave: () => void;
}

export default function RoomControls({
  isMember,
  isLive,
  canUseMic,
  micEnabled,
  canModerate,
  canRaiseHand,
  canTakeSeat,
  requestPending,
  busy,
  moreOpen,
  muteOpen,
  muteContent,
  onToggleMore,
  onToggleMute,
  onToggleMic,
  onRaiseHand,
  onOpenGifts,
  onReaction,
  onLeave
}: RoomControlsProps) {
  if (!isMember) return null;

  return (
    <footer className="room-ui-controls">
      {muteOpen && <div className="room-ui-more-panel" aria-label="Kontrol mute speaker">{muteContent}</div>}
      <div className="room-ui-control-list">
        <button
          type="button"
          className="room-ui-control"
          disabled={!canModerate || !isLive || busy}
          title={!canModerate ? "Khusus host/moderator" : undefined}
          aria-expanded={muteOpen}
          onClick={onToggleMute}
        >
          <span><MicOff size={21} /></span><small>Mute</small>
        </button>
        <button
          type="button"
          className="room-ui-control"
          disabled={!isLive || !canUseMic || busy}
          title={!canUseMic ? "Minta kursi dulu" : undefined}
          aria-pressed={micEnabled}
          onClick={onToggleMic}
        >
          <span>{micEnabled ? <Mic size={21} /> : <MicOff size={21} />}</span><small>{micEnabled ? "Mic Aktif" : "Mic Mati"}</small>
        </button>
        <button
          type="button"
          className="room-ui-control"
          disabled={!isLive || (!canRaiseHand && !canTakeSeat) || (requestPending && !canTakeSeat) || busy}
          onClick={onRaiseHand}
          title={canTakeSeat ? "Ambil kursi mikrofon yang tersedia" : !canRaiseHand ? "Hanya listener dapat mengangkat tangan" : undefined}
        >
          <span><Hand size={21} /></span><small>{canTakeSeat ? "Ambil Kursi" : requestPending ? "Menunggu" : "Angkat Tangan"}</small>
        </button>
        <button type="button" className="room-ui-control" disabled={!isLive || busy} onClick={onOpenGifts}>
          <span><Gift size={21} /></span><small>Hadiah</small>
        </button>
        <button type="button" className="room-ui-control" disabled={!isLive || busy} onClick={onReaction}>
          <span><Smile size={21} /></span><small>Reaksi</small>
        </button>
        <button type="button" className="room-ui-control" aria-expanded={moreOpen} aria-haspopup="dialog" onClick={onToggleMore}>
          <span><MoreHorizontal size={21} /></span><small>Lainnya</small>
        </button>
        <button type="button" className="room-ui-exit" disabled={busy} onClick={onLeave}>
          <LogOut size={17} /><span>Keluar Room</span>
        </button>
      </div>
    </footer>
  );
}
