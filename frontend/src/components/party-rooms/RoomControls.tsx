"use client";

import { Gift, Hand, LogOut, Mic, MicOff, MoreHorizontal } from "lucide-react";
import type { ReactNode } from "react";

interface RoomControlsProps {
  isMember: boolean;
  isLive: boolean;
  canRaiseHand: boolean;
  requestPending: boolean;
  busy: boolean;
  moreOpen: boolean;
  moreContent: ReactNode;
  onToggleMore: () => void;
  onRaiseHand: () => void;
  onOpenGifts: () => void;
  onLeave: () => void;
}

export default function RoomControls({
  isMember,
  isLive,
  canRaiseHand,
  requestPending,
  busy,
  moreOpen,
  moreContent,
  onToggleMore,
  onRaiseHand,
  onOpenGifts,
  onLeave
}: RoomControlsProps) {
  if (!isMember) return null;

  return (
    <footer className="room-ui-controls">
      {moreOpen && <div className="room-ui-more-panel">{moreContent}</div>}
      <div className="room-ui-control-list">
        <button type="button" className="room-ui-control" disabled title="Voice belum aktif karena LiveKit masih stub">
          <span><Mic size={21} /></span><small>Mic</small>
        </button>
        <button type="button" className="room-ui-control" disabled title="Voice belum aktif karena LiveKit masih stub">
          <span><MicOff size={21} /></span><small>Mute</small>
        </button>
        <button
          type="button"
          className="room-ui-control"
          disabled={!isLive || !canRaiseHand || requestPending || busy}
          onClick={onRaiseHand}
          title={!canRaiseHand ? "Hanya listener dapat mengangkat tangan" : undefined}
        >
          <span><Hand size={21} /></span><small>{requestPending ? "Menunggu" : "Angkat Tangan"}</small>
        </button>
        <button type="button" className="room-ui-control" onClick={onOpenGifts}>
          <span><Gift size={21} /></span><small>Hadiah</small>
        </button>
        <button type="button" className="room-ui-control" aria-expanded={moreOpen} onClick={onToggleMore}>
          <span><MoreHorizontal size={21} /></span><small>Lainnya</small>
        </button>
        <button type="button" className="room-ui-exit" disabled={busy} onClick={onLeave}>
          <LogOut size={17} /><span>Keluar Room</span>
        </button>
      </div>
    </footer>
  );
}
