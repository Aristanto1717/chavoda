"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { Plus, Search, Users } from "lucide-react";
import { useRouter } from "next/navigation";
import { useAppServices } from "@/components/layout/AppShell";
import { PageTitle } from "@/components/ui/PiTalkUI";
import { createRoom, getVoiceCategories, joinRoom, listRooms, type VoiceCategory, type VoiceRoom } from "@/lib/api";


export default function ExplorePage() {
	const router = useRouter();
	const { notify } = useAppServices();
	const [rooms, setRooms] = useState<VoiceRoom[]>([]);
	const [category, setCategory] = useState<VoiceCategory | undefined>();
	const [search, setSearch] = useState("");
	const [loading, setLoading] = useState(true);
	const [modalOpen, setModalOpen] = useState(false);
	const [name, setName] = useState("");
	const [topic, setTopic] = useState("");
	const [roomCategory, setRoomCategory] = useState<VoiceCategory>("ngobrol");
	const [categories, setCategories] = useState<VoiceCategory[]>([]);
	const modalNameRef = useRef<HTMLInputElement>(null);
	const modalRef = useRef<HTMLFormElement>(null);

	useEffect(() => {
		if (!modalOpen) return;
		modalNameRef.current?.focus();
		const onKeyDown = (event: KeyboardEvent) => {
			if (event.key === "Escape") setModalOpen(false);
			if (event.key === "Tab" && modalRef.current) {
				const focusable = modalRef.current.querySelectorAll<HTMLElement>("button:not([disabled]), input:not([disabled]), select:not([disabled])");
				if (focusable.length === 0) return;
				const first = focusable[0];
				const last = focusable[focusable.length - 1];
				if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
				else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
			}
		};
		document.addEventListener("keydown", onKeyDown);
		return () => document.removeEventListener("keydown", onKeyDown);
	}, [modalOpen]);

	async function refreshRooms(nextCategory = category) {
		setLoading(true);
		try { setRooms(await listRooms(nextCategory)); } catch { setRooms([]); } finally { setLoading(false); }
	}

	useEffect(() => {
		void listRooms(undefined)
			.then(setRooms)
			.catch(() => setRooms([]))
			.finally(() => setLoading(false));
		void getVoiceCategories().then(setCategories).catch(() => setCategories(["musik", "game", "ngobrol", "edukasi", "lainnya"]));
	}, []);

	async function submitRoom(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		try {
			const room = await createRoom({ name: name.trim(), topic: topic.trim(), category: roomCategory });
			notify("Voice room dibuat");
			setModalOpen(false);
			router.push(`/rooms/${room.id}`);
		} catch (error) { notify(error instanceof Error ? error.message : "Room belum dapat dibuat"); }
	}

	async function handleJoin(room: VoiceRoom) {
		try { await joinRoom(room.id); notify("Masuk room (voice belum aktif)"); router.push(`/rooms/${room.id}`); }
		catch (error) { notify(error instanceof Error ? error.message : "Gagal masuk room"); }
	}

	const visibleRooms = rooms.filter((room) => {
		const needle = search.trim().toLowerCase();
		return !needle || room.name.toLowerCase().includes(needle) || room.topic.toLowerCase().includes(needle);
	});

	return (
		<>
			<PageTitle
				eyebrow="TEMUKAN SUASANA BARU"
				title="Jelajahi room"
				subtitle="Masuk, dengarkan, dan ikut ngobrol."
			/>
			<label className="search-box"><Search size={15} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Cari room atau topik" /></label>
			<div className="filter-row"><button className={category === undefined ? "filter-active" : ""} onClick={() => { setCategory(undefined); void refreshRooms(undefined); }}>Semua</button>{categories.map((item) => <button key={item} className={category === item ? "filter-active" : ""} onClick={() => { setCategory(item); void refreshRooms(item); }}>{item}</button>)}</div>
			<button className="create-room-card" onClick={() => setModalOpen(true)}>
				<span className="create-icon">
					<Plus size={21} />
				</span>
				<span>
					<strong>Buat Voice Room</strong>
					<small>Undang teman untuk ngobrol</small>
				</span>
				<span aria-hidden="true">›</span>
			</button>
			<div className="section-row">
				<h2>Room yang lagi ramai</h2>
			</div>
			<div className="room-list room-list-large">
				{loading ? <div className="transaction-state">Memuat room...</div> : visibleRooms.length === 0 ? <div className="empty-state"><strong>Belum ada room</strong><small>Buat room pertama untuk mulai ngobrol.</small></div> : visibleRooms.map((room) => <article className="voice-room-card" key={room.id}><div><strong>{room.name}</strong><small>{room.topic}</small><em className="room-category-tag">{room.category}</em></div><span><Users size={13} /> {room.listenerCount}</span><button type="button" onClick={() => void handleJoin(room)}>Masuk</button></article>)}
			</div>
			{modalOpen && <div className="room-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setModalOpen(false); }}><form ref={modalRef} role="dialog" aria-modal="true" aria-labelledby="create-room-title" className="room-modal" onSubmit={submitRoom}><strong id="create-room-title">Buat Voice Room</strong><label><span>Nama room</span><input ref={modalNameRef} required maxLength={60} value={name} onChange={(event) => setName(event.target.value)} /></label><label><span>Topik</span><input required maxLength={120} value={topic} onChange={(event) => setTopic(event.target.value)} /></label><label><span>Kategori</span><select value={roomCategory} onChange={(event) => setRoomCategory(event.target.value as VoiceCategory)}><option value="musik">Musik</option><option value="game">Game</option><option value="ngobrol">Ngobrol</option><option value="edukasi">Edukasi</option><option value="lainnya">Lainnya</option></select></label><button type="submit" className="primary-button">Buat Room</button><button type="button" className="room-modal-close" onClick={() => setModalOpen(false)} aria-label="Tutup formulir buat room">×</button></form></div>}
		</>
	);
}
