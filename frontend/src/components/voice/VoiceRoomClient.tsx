"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Mic, MicOff, PhoneOff } from "lucide-react";
import { Room, RoomEvent, Track, type RemoteTrack, type RemoteTrackPublication, type Participant } from "livekit-client";

interface VoiceRoomClientProps {
  token: string;
  url: string;
  roomName: string;
  onLeave: () => void;
}

interface ParticipantView {
  identity: string;
  name: string;
  isLocal: boolean;
  isMuted: boolean;
}

export default function VoiceRoomClient({ token, url, roomName, onLeave }: VoiceRoomClientProps) {
  const roomRef = useRef<Room | null>(null);
  const audioElementsRef = useRef(new Set<HTMLMediaElement>());
  const [connectionState, setConnectionState] = useState("Menghubungkan...");
  const [error, setError] = useState<string | null>(null);
  const [muted, setMuted] = useState(false);
  const [participants, setParticipants] = useState<ParticipantView[]>([]);

  const refreshParticipants = useCallback((room: Room) => {
    const views: ParticipantView[] = [];
    const local = room.localParticipant;
    views.push({
      identity: local.identity,
      name: local.name || "Anda",
      isLocal: true,
      isMuted: !local.isMicrophoneEnabled,
    });
    room.remoteParticipants.forEach((participant) => {
      views.push({
        identity: participant.identity,
        name: participant.name || participant.identity,
        isLocal: false,
        isMuted: !participant.isMicrophoneEnabled,
      });
    });
    setParticipants(views);
  }, []);

  const disconnect = useCallback(() => {
    const room = roomRef.current;
    if (room) {
      room.localParticipant.getTrackPublication(Track.Source.Microphone)?.track?.stop();
      room.remoteParticipants.forEach((participant) => {
        participant.getTrackPublication(Track.Source.Microphone)?.track?.detach();
      });
      room.disconnect(true);
    }
    audioElementsRef.current.forEach((element) => {
      element.pause();
      element.remove();
    });
    audioElementsRef.current.clear();
    roomRef.current = null;
  }, []);

  useEffect(() => {
    let active = true;
    const room = new Room({
      adaptiveStream: true,
      dynacast: true,
    });
    roomRef.current = room;

    const refresh = () => {
      if (active) refreshParticipants(room);
    };

    const onTrackSubscribed = (
      track: RemoteTrack,
      publication: RemoteTrackPublication,
      participant: Participant
    ) => {
      void publication;
      if (track.kind !== Track.Kind.Audio) return;
      const element = track.attach();
      element.autoplay = true;
      element.setAttribute("data-livekit-participant", participant.identity);
      document.body.appendChild(element);
      audioElementsRef.current.add(element);
      refresh();
    };

    const onTrackUnsubscribed = (
      track: RemoteTrack,
      publication: RemoteTrackPublication
    ) => {
      void publication;
      if (track.kind !== Track.Kind.Audio) return;
      track.detach().forEach((element) => {
        element.pause();
        element.remove();
        audioElementsRef.current.delete(element);
      });
      refresh();
    };

    room.on(RoomEvent.TrackSubscribed, onTrackSubscribed);
    room.on(RoomEvent.TrackUnsubscribed, onTrackUnsubscribed);
    room.on(RoomEvent.ParticipantConnected, refresh);
    room.on(RoomEvent.ParticipantDisconnected, refresh);
    room.on(RoomEvent.LocalTrackUnpublished, refresh);
    room.on(RoomEvent.ConnectionStateChanged, (state) => {
      if (!active) return;
      setConnectionState(state === "connected" ? "Terhubung" : state === "reconnecting" ? "Menghubungkan ulang..." : "Terputus");
      refresh();
    });

    void (async () => {
      try {
        await room.connect(url, token);
        await room.localParticipant.setMicrophoneEnabled(true);
        if (!active) {
          disconnect();
          return;
        }
        setMuted(false);
        setError(null);
        refresh();
      } catch {
        if (!active) return;
        setError("Tidak dapat mengaktifkan suara. Periksa izin mikrofon dan koneksi internet, lalu coba lagi.");
        setConnectionState("Gagal terhubung");
      }
    })();

    return () => {
      active = false;
      disconnect();
    };
  }, [disconnect, refreshParticipants, token, url]);

  async function toggleMute() {
    const room = roomRef.current;
    if (!room) return;
    try {
      const nextMuted = !muted;
      await room.localParticipant.setMicrophoneEnabled(!nextMuted);
      setMuted(nextMuted);
      refreshParticipants(room);
    } catch {
      setError("Mikrofon tidak dapat diubah. Periksa izin browser.");
    }
  }

  function handleLeave() {
    disconnect();
    onLeave();
  }

  return (
    <section className="voice-room-client" aria-label={`Voice room ${roomName}`}>
      <div className="voice-room-header">
        <span className="voice-room-status"><i data-connected={connectionState === "Terhubung"} /> {connectionState}</span>
        <strong>{roomName}</strong>
      </div>

      {error && <p className="voice-room-error" role="alert">{error}</p>}

      <div className="voice-participant-list" aria-label="Daftar peserta">
        {participants.map((participant) => (
          <article className="voice-participant" key={participant.identity}>
            <span className={`voice-participant-avatar ${participant.isMuted ? "is-muted" : ""}`}>
              {participant.name.charAt(0).toUpperCase()}
            </span>
            <span><strong>{participant.name}</strong><small>{participant.isLocal ? "Anda" : participant.isMuted ? "Microphone mute" : "Sedang bicara"}</small></span>
          </article>
        ))}
      </div>

      <div className="voice-room-actions">
        <button type="button" className="voice-mute-button" onClick={() => void toggleMute()} aria-label={muted ? "Aktifkan mikrofon" : "Bisukan mikrofon"}>
          {muted ? <MicOff size={18} /> : <Mic size={18} />}
          {muted ? "Aktifkan Mic" : "Mute"}
        </button>
        <button type="button" className="voice-leave-button" onClick={handleLeave}>
          <PhoneOff size={18} /> Tinggalkan
        </button>
      </div>
    </section>
  );
}
