"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { useAppServices } from "@/components/layout/AppShell";
import { PageTitle } from "@/components/ui/ChavodaUI";
import { ApiError, closePartyRoom, createPartyRoom, getMyPartyRoom, type CreatePartyRoomInput, type PartyRoomCategory, type PartyRoomType, type PartyRoomVisibility } from "@/lib/api";

export default function CreatePartyRoomPage() {
  const router = useRouter();
  const { notify } = useAppServices();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState<PartyRoomCategory>("ngobrol");
  const [type, setType] = useState<PartyRoomType>("public");
  const [visibility, setVisibility] = useState<PartyRoomVisibility>("public");
  const [password, setPassword] = useState("");
  const [rules, setRules] = useState("");
  const [welcomeMessage, setWelcomeMessage] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [activeRoomId, setActiveRoomId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void getMyPartyRoom().then(({ room }) => {
      if (active && room) router.replace(`/rooms/${encodeURIComponent(room.id)}`);
    }).catch((error: unknown) => {
      if (active) notify(error instanceof Error ? error.message : "Room aktif belum dapat diperiksa");
    });
    return () => { active = false; };
  }, [notify, router]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (type === "password" && !password.trim()) {
      notify("Masukkan password room");
      return;
    }
    setSubmitting(true);
    const input: CreatePartyRoomInput = {
      name: name.trim(),
      description: description.trim(),
      category,
      type,
      visibility,
      ...(type === "password" ? { password } : {}),
      rules: rules.trim(),
      welcomeMessage: welcomeMessage.trim()
    };
    try {
      const room = await createPartyRoom(input);
      notify("Party room dibuat");
      router.replace(`/rooms/${encodeURIComponent(room.id)}`);
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) {
        setActiveRoomId(error.roomId ?? null);
      }
      notify(error instanceof Error ? error.message : "Party room belum dapat dibuat");
      setSubmitting(false);
    }
  }

  async function closeActiveRoom() {
    if (!activeRoomId) return;
    setSubmitting(true);
    try {
      await closePartyRoom(activeRoomId);
      setActiveRoomId(null);
      notify("Room sebelumnya ditutup. Kamu bisa membuat room baru.");
    } catch (error) {
      notify(error instanceof Error ? error.message : "Room aktif belum dapat ditutup");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="party-create-page">
      <Link href="/explore" className="back-link"><ArrowLeft size={17} /> Kembali ke Explore</Link>
      <PageTitle eyebrow="BUAT RUANG BERSAMA" title="Buat Party Room" subtitle="Siapkan ruang ngobrol dengan 10 kursi mikrofon." />
      {activeRoomId && (
        <aside className="party-active-room-banner" role="alert">
          <p>Kamu masih memiliki room aktif. Tutup room sebelumnya terlebih dahulu.</p>
          <div>
            <Link href={`/rooms/${encodeURIComponent(activeRoomId)}`}>Buka Room</Link>
            <button type="button" disabled={submitting} onClick={() => void closeActiveRoom()}>{submitting ? "Memproses..." : "Tutup Room"}</button>
          </div>
        </aside>
      )}
      <form className="party-create-form" onSubmit={(event) => void submit(event)}>
        <label>
          <span>Nama room</span>
          <input required maxLength={60} value={name} onChange={(event) => setName(event.target.value)} />
        </label>
        <label>
          <span>Deskripsi</span>
          <textarea maxLength={500} rows={3} value={description} onChange={(event) => setDescription(event.target.value)} />
        </label>
        <label>
          <span>Kategori</span>
          <select value={category} onChange={(event) => setCategory(event.target.value as PartyRoomCategory)}>
            <option value="musik">Musik</option>
            <option value="game">Game</option>
            <option value="ngobrol">Ngobrol</option>
            <option value="edukasi">Edukasi</option>
            <option value="lainnya">Lainnya</option>
          </select>
        </label>
        <label>
          <span>Visibilitas</span>
          <select value={visibility} onChange={(event) => {
            const nextVisibility = event.target.value as PartyRoomVisibility;
            setVisibility(nextVisibility);
            if (nextVisibility === "locked") setType("public");
          }}>
            <option value="public">Publik — tampil di Explore</option>
            <option value="locked">Locked — undangan saja</option>
          </select>
        </label>
        {visibility === "public" && (
          <label>
            <span>Akses masuk</span>
            <select value={type} onChange={(event) => setType(event.target.value as PartyRoomType)}>
              <option value="public">Langsung masuk</option>
              <option value="password">Minta password</option>
            </select>
          </label>
        )}
        {type === "password" && (
          <label>
            <span>Password room</span>
            <input required minLength={1} maxLength={128} type="password" autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} />
          </label>
        )}
        <label>
          <span>Rules</span>
          <textarea maxLength={1000} rows={3} value={rules} onChange={(event) => setRules(event.target.value)} />
        </label>
        <label>
          <span>Pesan sambutan</span>
          <textarea maxLength={500} rows={2} value={welcomeMessage} onChange={(event) => setWelcomeMessage(event.target.value)} />
        </label>
        <button className="primary-button" type="submit" disabled={submitting}>{submitting ? "Membuat..." : "Buat Room"}</button>
      </form>
    </div>
  );
}
