"use client";

import { ChevronDown, Ellipsis, Headphones, LockKeyhole, Unlock, UserPlus, Users, X } from "lucide-react";
import type { PartyRoom } from "@/lib/api";

interface RoomHeaderProps {
  room: PartyRoom;
  listenerCount: number;
  canInvite: boolean;
  canManageRoom: boolean;
  canMinimize: boolean;
  busy: boolean;
  onInvite: () => void;
  onToggleRoomLock: () => void;
  onToggleMore: () => void;
  onMinimize: () => void;
  onExit: () => void;
}

export default function RoomHeader({
  room,
  listenerCount,
  canInvite,
  canManageRoom,
  canMinimize,
  busy,
  onInvite,
  onToggleRoomLock,
  onToggleMore,
  onMinimize,
  onExit
}: RoomHeaderProps) {
  return (
    <header className="room-ui-header">
      <div className="room-ui-avatar" aria-hidden="true"><Headphones size={28} /></div>
      <div className="room-ui-heading">
        <h1>{room.name}</h1>
        <span className="room-ui-room-id">ID Room: {room.id.slice(0, 8)}</span>
        <div className="room-ui-badges">
          <span className="room-ui-badge">{room.category}</span>
          <span className={`room-ui-badge ${room.visibility === "locked" ? "room-ui-badge-locked" : "room-ui-badge-public"}`}>
            {room.visibility === "locked" ? "LOCKED" : room.type === "password" ? "PASSWORD" : "PUBLIK"}
          </span>
          <span className={`room-ui-badge ${room.isLive ? "room-ui-badge-live" : ""}`}>
            {room.isLive ? "LIVE" : "DITUTUP"}
          </span>
          <span className="room-ui-listener-total"><Users size={14} /> {listenerCount}</span>
        </div>
      </div>
      <div className="room-ui-header-actions">
        {canInvite && (
          <button type="button" className="room-ui-invite" onClick={onInvite}>
            <UserPlus size={16} /> Undang
          </button>
        )}
        {canManageRoom && (
          <button type="button" className="room-ui-icon-button" aria-label={room.visibility === "locked" ? "Buka room" : "Kunci room"} disabled={busy} onClick={onToggleRoomLock}>
            {room.visibility === "locked" ? <Unlock size={18} /> : <LockKeyhole size={18} />}
          </button>
        )}
        <button type="button" className="room-ui-icon-button" aria-label="Lainnya" onClick={onToggleMore}>
          <Ellipsis size={20} />
        </button>
        {canMinimize && (
          <button type="button" className="room-ui-icon-button" aria-label="Minimalkan room" onClick={onMinimize}>
            <ChevronDown size={20} />
          </button>
        )}
        <button type="button" className="room-ui-icon-button" aria-label="Keluar room" disabled={busy} onClick={onExit}>
          <X size={20} />
        </button>
      </div>
    </header>
  );
}
