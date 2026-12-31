"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import {
  Bell,
  ChevronLeft,
  Copy,
  Info,
  LogOut,
  LockKeyhole,
  Mic,
  MicOff,
  ShieldCheck,
  UserPlus,
  Users,
  VolumeX,
  X
} from "lucide-react";
import type { PartyRoom, PartyRoomMember } from "@/lib/api";

interface RoomMoreMenuProps {
  room: PartyRoom;
  members: PartyRoomMember[];
  listenerCount: number;
  speakerCount: number;
  canModerate: boolean;
  isHost: boolean;
  canRemoveModerator: boolean;
  hasSpeakers: boolean;
  isSpeaker: boolean;
  selfMicEnabled: boolean;
  busy: boolean;
  onClose: () => void;
  onShare: () => void;
  onInvite: (target: string) => Promise<boolean>;
  onToggleLock: () => Promise<boolean>;
  onMuteAll: () => Promise<boolean>;
  onSelfMic: () => Promise<boolean>;
  onAppointModerator: (uid: string) => Promise<boolean>;
  onRemoveModerator: (uid: string) => Promise<boolean>;
  onCloseRoom: () => void;
  onLeave: () => void;
}

type Panel = "info" | "invite" | "moderators" | "notifications" | null;

export default function RoomMoreMenu({
  room,
  members,
  listenerCount,
  speakerCount,
  canModerate,
  isHost,
  canRemoveModerator,
  hasSpeakers,
  isSpeaker,
  selfMicEnabled,
  busy,
  onClose,
  onShare,
  onInvite,
  onToggleLock,
  onMuteAll,
  onSelfMic,
  onAppointModerator,
  onRemoveModerator,
  onCloseRoom,
  onLeave
}: RoomMoreMenuProps) {
  const [panel, setPanel] = useState<Panel>(null);
  const [inviteTarget, setInviteTarget] = useState("");

  async function handleInvite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const target = inviteTarget.trim();
    if (!target || busy) return;
    const success = await onInvite(target);
    if (success) {
      setInviteTarget("");
      setPanel(null);
    }
  }

  function confirmLeave() {
    if (window.confirm("Keluar dari Party Room ini?")) onLeave();
  }

  function confirmClose() {
    if (window.confirm("Tutup room untuk semua peserta?")) onCloseRoom();
  }

  const menuItem = (label: string, icon: ReactNode, action: () => void, options?: { destructive?: boolean; disabled?: boolean; title?: string }) => (
    <button
      type="button"
      className={`room-more-menu-item${options?.destructive ? " room-more-menu-danger" : ""}`}
      aria-label={label}
      disabled={busy || options?.disabled}
      title={options?.title}
      onClick={action}
    >
      <span className="room-more-menu-icon">{icon}</span>
      <span>{label}</span>
    </button>
  );

  return (
    <>
      <header>
        {panel && (
          <button type="button" aria-label="Kembali ke menu lainnya" onClick={() => setPanel(null)}>
            <ChevronLeft size={18} />
          </button>
        )}
        <h2 id="room-ui-more-title">{panel === "info" ? "Info Room" : panel === "invite" ? "Undang Teman" : panel === "moderators" ? "Kelola Moderator" : panel === "notifications" ? "Pengaturan Notifikasi" : "Lainnya"}</h2>
        <button type="button" aria-label="Tutup menu lainnya" onClick={onClose}><X size={18} /></button>
      </header>
      {panel === null ? (
        <div className="room-more-menu-list">
          {menuItem("Info Room", <Info size={18} />, () => setPanel("info"))}
          {menuItem("Bagikan Room", <Copy size={18} />, onShare)}
          {menuItem("Pengaturan Notifikasi Room", <Bell size={18} />, () => setPanel("notifications"))}
          {canModerate && menuItem("Undang Teman", <UserPlus size={18} />, () => setPanel("invite"))}
          {canModerate && menuItem(room.visibility === "locked" ? "Buka Kunci Room" : "Kunci Room", <LockKeyhole size={18} />, () => void onToggleLock())}
          {canModerate && hasSpeakers && menuItem("Matikan Semua Speaker", <VolumeX size={18} />, () => void onMuteAll())}
          {isSpeaker && menuItem(selfMicEnabled ? "Tutup Off-mic" : "Nyalakan Mic", selfMicEnabled ? <MicOff size={18} /> : <Mic size={18} />, () => void onSelfMic())}
          {!isSpeaker && menuItem("Tutup Off-mic", <MicOff size={18} />, () => {}, { disabled: true, title: "Hanya speaker dapat mengatur mic pribadi" })}
          {isHost
            ? menuItem("Kelola Moderator", <ShieldCheck size={18} />, () => setPanel("moderators"))
            : canModerate && menuItem("Kelola Moderator (Host)", <ShieldCheck size={18} />, () => {}, {
              disabled: true,
              title: "Hanya host yang dapat mengelola moderator"
            })}
          {isHost
            ? menuItem("Tutup Room", <X size={18} />, confirmClose, { destructive: true })
            : canModerate && menuItem("Tutup Room (Host)", <X size={18} />, () => {}, {
              destructive: true,
              disabled: true,
              title: "Hanya host yang dapat menutup room"
            })}
          {menuItem("Keluar Room", <LogOut size={18} />, confirmLeave, { destructive: true })}
        </div>
      ) : panel === "info" ? (
        <div className="room-more-panel-card">
          <strong>{room.name}</strong>
          <span>ID: {room.id}</span>
          <span>Visibility: {room.visibility === "locked" ? "Terkunci" : "Publik"}</span>
          <span>Host: {room.hostName}</span>
          <span><Users size={15} /> {speakerCount + listenerCount} peserta · {speakerCount} speaker · {listenerCount} pendengar</span>
        </div>
      ) : panel === "notifications" ? (
        <div className="room-more-panel-card"><strong>Segera hadir</strong><span>Pengaturan notifikasi room belum tersedia.</span></div>
      ) : panel === "invite" ? (
        <form className="room-more-panel-form" onSubmit={handleInvite}>
          <label htmlFor="room-more-invite">CHAVODA ID atau username</label>
          <input id="room-more-invite" value={inviteTarget} onChange={(event) => setInviteTarget(event.target.value)} placeholder="Masukkan CHAVODA ID/username" />
          <button type="submit" disabled={busy || !inviteTarget.trim()}>{busy ? "Mengirim..." : "Kirim Undangan"}</button>
        </form>
      ) : (
        <div className="room-more-moderators">
          {members.filter((member) => member.uid !== room.hostId).map((member) => (
            <div key={member.uid}>
              <span>{member.userName || member.uid}</span>
              {member.role === "moderator" ? (
                canRemoveModerator ? (
                  <button type="button" disabled={busy} onClick={() => void onRemoveModerator(member.uid)}>Hapus</button>
                ) : <small>Moderator</small>
              ) : (
                <button type="button" disabled={busy} onClick={() => void onAppointModerator(member.uid)}>Jadikan Moderator</button>
              )}
            </div>
          ))}
        </div>
      )}
    </>
  );
}
