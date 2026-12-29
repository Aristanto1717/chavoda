"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { Plus, Search, Users } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAppServices } from "@/components/layout/AppShell";
import { PageTitle } from "@/components/ui/ChavodaUI";
import { createChatThread, createRoom, discoverUsers, getVoiceCategories, joinRoom, listPartyRooms, listRooms, sendFriendRequest, type DiscoverUser, type PartyRoom, type VoiceCategory, type VoiceRoom } from "@/lib/api";


export default function ExplorePage() {
	const router = useRouter();
	const { notify } = useAppServices();
	const [rooms, setRooms] = useState<VoiceRoom[]>([]);
	const [partyRooms, setPartyRooms] = useState<PartyRoom[]>([]);
	const [partyRoomCursor, setPartyRoomCursor] = useState<string | null>(null);
	const [partyRoomsLoading, setPartyRoomsLoading] = useState(true);
	const [category, setCategory] = useState<VoiceCategory | undefined>();
	const [search, setSearch] = useState("");
	const [loading, setLoading] = useState(true);
	const [modalOpen, setModalOpen] = useState(false);
	const [name, setName] = useState("");
	const [topic, setTopic] = useState("");
	const [roomCategory, setRoomCategory] = useState<VoiceCategory>("ngobrol");
	const [categories, setCategories] = useState<VoiceCategory[]>([]);
	const [discoverGender, setDiscoverGender] = useState<"male" | "female" | "any">("any");
	const [discoverMinAge, setDiscoverMinAge] = useState("");
	const [discoverMaxAge, setDiscoverMaxAge] = useState("");
	const [discoveredUsers, setDiscoveredUsers] = useState<DiscoverUser[]>([]);
	const [discoverCursor, setDiscoverCursor] = useState<string | null>(null);
	const [discoverLoading, setDiscoverLoading] = useState(false);
	const [discoverError, setDiscoverError] = useState<string | null>(null);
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
		void listPartyRooms()
			.then((result) => {
				setPartyRooms(result.rooms);
				setPartyRoomCursor(result.nextCursor);
			})
			.catch((error: unknown) => notify(error instanceof Error ? error.message : "Party room belum dapat dimuat"))
			.finally(() => setPartyRoomsLoading(false));
		void getVoiceCategories().then(setCategories).catch(() => setCategories([]));
	}, [notify]);

	async function loadMorePartyRooms() {
		if (!partyRoomCursor || partyRoomsLoading) return;
		setPartyRoomsLoading(true);
		try {
			const result = await listPartyRooms(partyRoomCursor);
			setPartyRooms((current) => [...current, ...result.rooms]);
			setPartyRoomCursor(result.nextCursor);
		} catch (error) {
			notify(error instanceof Error ? error.message : "Party room belum dapat dimuat");
		} finally {
			setPartyRoomsLoading(false);
		}
	}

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

	async function applyDiscovery(cursor?: string) {
		const minAge = discoverMinAge ? Number(discoverMinAge) : undefined;
		const maxAge = discoverMaxAge ? Number(discoverMaxAge) : undefined;
		if ((minAge !== undefined && !Number.isInteger(minAge)) || (maxAge !== undefined && !Number.isInteger(maxAge))) {
			notify("Umur harus berupa bilangan bulat");
			return;
		}
		if (minAge !== undefined && maxAge !== undefined && minAge > maxAge) {
			notify("Umur minimum tidak boleh melebihi umur maksimum");
			return;
		}
		setDiscoverLoading(true);
		setDiscoverError(null);
		try {
			const result = await discoverUsers({ gender: discoverGender, minAge, maxAge, limit: 20, cursor });
			setDiscoveredUsers((current) => cursor ? [...current, ...result.users] : result.users);
			setDiscoverCursor(result.nextCursor);
		} catch (error) {
			setDiscoverError(error instanceof Error ? error.message : "Pengguna belum dapat dimuat");
		} finally {
			setDiscoverLoading(false);
		}
	}

	async function handleStartChat(profile: DiscoverUser) {
		try {
			const thread = await createChatThread(profile.uid);
			router.push(`/chat/${thread.id}`);
		} catch (error) {
			notify(error instanceof Error ? error.message : "Chat belum dapat dibuat");
		}
	}

	async function handleAddFriend(profile: DiscoverUser) {
		try {
			await sendFriendRequest(profile.uid);
			notify("Permintaan teman diproses");
		} catch (error) {
			notify(error instanceof Error ? error.message : "Permintaan teman gagal");
		}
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
			<section className="party-room-section">
				<div className="section-row">
					<h2>Party Room</h2>
					<Link className="party-create-link" href="/rooms/create"><Plus size={15} /> Buat Room</Link>
				</div>
				<p className="party-room-intro">Ngobrol bareng dengan hingga 10 kursi mikrofon.</p>
				<div className="party-room-list">
					{partyRoomsLoading && partyRooms.length === 0 ? <div className="transaction-state">Memuat party room...</div>
						: partyRooms.length === 0 ? <div className="empty-state"><strong>Belum ada party room</strong><small>Buat room publik pertama untuk mulai ngobrol.</small></div>
							: partyRooms.map((room) => (
								<article className="party-room-card" key={room.id}>
									<div className="party-room-card-info">
										<strong>{room.name}</strong>
										<small>{room.description || room.category}</small>
										<span>{room.category} · {room.listenerCount} pendengar · 10 kursi</span>
									</div>
									<Link href={`/rooms/${encodeURIComponent(room.id)}`}>Buka</Link>
								</article>
							))}
				</div>
				{partyRoomCursor && <button className="room-leave-button" type="button" disabled={partyRoomsLoading} onClick={() => void loadMorePartyRooms()}>{partyRoomsLoading ? "Memuat..." : "Muat party room lainnya"}</button>}
			</section>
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
			<section className="profile-friends discover-section">
				<div className="section-row"><h2>Temukan teman</h2></div>
				<div className="filter-row">
					<label><span className="sr-only">Gender pengguna</span><select value={discoverGender} onChange={(event) => setDiscoverGender(event.target.value as typeof discoverGender)}><option value="any">Semua gender</option><option value="male">Pria</option><option value="female">Wanita</option></select></label>
					<label><span className="sr-only">Umur minimum</span><input type="number" min="13" max="100" placeholder="Umur min" value={discoverMinAge} onChange={(event) => setDiscoverMinAge(event.target.value)} /></label>
					<label><span className="sr-only">Umur maksimum</span><input type="number" min="13" max="100" placeholder="Umur maks" value={discoverMaxAge} onChange={(event) => setDiscoverMaxAge(event.target.value)} /></label>
					<button type="button" onClick={() => void applyDiscovery()}>Terapkan</button>
				</div>
				{discoveredUsers.length === 0 && !discoverLoading && !discoverError && <div className="empty-state"><strong>Belum ada hasil</strong><small>Terapkan filter untuk mencari pengguna yang dapat ditemukan.</small></div>}
				{discoverError && <p className="gift-form-error" role="alert">{discoverError}</p>}
				{discoverLoading && <div className="transaction-state">Mencari pengguna...</div>}
				{discoveredUsers.length > 0 && <div className="leader-list">
					{discoveredUsers.map((profile) => <article className="leader-row discover-user-row" key={profile.uid}>
						<span className="profile-avatar avatar-sm avatar-fallback">{profile.displayName.charAt(0).toUpperCase()}</span>
						<span><strong>{profile.displayName}{profile.age === null ? "" : ` · ${profile.age}`}</strong><small>{profile.gender ?? "Gender belum diisi"}{profile.bio ? ` · ${profile.bio}` : ""}</small></span>
						<button type="button" onClick={() => void handleStartChat(profile)}>Chat</button>
						<button type="button" onClick={() => void handleAddFriend(profile)}>Tambah</button>
					</article>)}
				</div>}
				{discoverCursor && <button className="room-leave-button" type="button" disabled={discoverLoading} onClick={() => void applyDiscovery(discoverCursor)}>Muat lainnya</button>}
			</section>
			{modalOpen && <div className="room-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setModalOpen(false); }}><form ref={modalRef} role="dialog" aria-modal="true" aria-labelledby="create-room-title" className="room-modal" onSubmit={submitRoom}><strong id="create-room-title">Buat Voice Room</strong><label><span>Nama room</span><input ref={modalNameRef} required maxLength={60} value={name} onChange={(event) => setName(event.target.value)} /></label><label><span>Topik</span><input required maxLength={120} value={topic} onChange={(event) => setTopic(event.target.value)} /></label><label><span>Kategori</span><select value={roomCategory} onChange={(event) => setRoomCategory(event.target.value as VoiceCategory)}><option value="musik">Musik</option><option value="game">Game</option><option value="ngobrol">Ngobrol</option><option value="edukasi">Edukasi</option><option value="lainnya">Lainnya</option></select></label><button type="submit" className="primary-button">Buat Room</button><button type="button" className="room-modal-close" onClick={() => setModalOpen(false)} aria-label="Tutup formulir buat room">×</button></form></div>}
		</>
	);
}
