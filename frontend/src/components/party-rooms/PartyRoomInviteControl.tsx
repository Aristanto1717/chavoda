"use client";

import { useState, type FormEvent } from "react";
import { useAppServices } from "@/components/layout/AppShell";
import { inviteToPartyRoom } from "@/lib/api";

export default function PartyRoomInviteControl({ roomId }: { roomId: string }) {
  const { notify } = useAppServices();
  const [target, setTarget] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = target.trim();
    if (!value) return;
    setBusy(true);
    try {
      await inviteToPartyRoom(roomId, value);
      setTarget("");
      notify("Undangan room dikirim (berlaku 24 jam)");
    } catch (error) {
      notify(error instanceof Error ? error.message : "Undangan room gagal dikirim");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="party-room-invite-control" onSubmit={(event) => void submit(event)}>
      <label htmlFor={`party-room-invite-${roomId}`}>Undang dengan Chavoda ID atau username</label>
      <div>
        <input
          id={`party-room-invite-${roomId}`}
          value={target}
          maxLength={128}
          onChange={(event) => setTarget(event.target.value)}
          placeholder="username atau Chavoda ID"
        />
        <button type="submit" disabled={busy || !target.trim()}>{busy ? "Mengirim..." : "Undang"}</button>
      </div>
    </form>
  );
}
