"use client";

import { useEffect, useState } from "react";
import { LockKeyhole, Plus, Search, Users, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAppServices } from "@/components/layout/AppShell";
import { PageTitle } from "@/components/ui/ChavodaUI";
import PartyRoomInviteControl from "@/components/party-rooms/PartyRoomInviteControl";
import AvatarInitial from "@/components/ui/AvatarInitial";
import GenderAgeBadge from "@/components/ui/GenderAgeBadge";
import { ApiError, closePartyRoom, createChatThread, discoverUsers, findRandomPartyRoom, getMyPartyRoom, getVoiceCategories, joinPartyRoom, joinRoom, listPartyRooms, listRooms, sendFriendRequest, type DiscoverUser, type PartyRoom, type PartyRoomCategory, type VoiceCategory, type VoiceRoom } from "@/lib/api";


export default function ExplorePage() {
	const router = useRouter();
	const { notify } = useAppServices();
	const [rooms, setRooms] = useState<VoiceRoom[]>([]);
	const [partyRooms, setPartyRooms] = useState<PartyRoom[]>([]);
	const [partyRoomCursor, setPartyRoomCursor] = useState<string | null>(null);
	const [partyRoomsLoading, setPartyRoomsLoading] = useState(true);
	const [partyRoomTab, setPartyRoomTab] = useState<"for-you" | "popular" | "new" | "category">("for-you");
	const [partyCategory, setPartyCategory] = useState<PartyRoomCategory | "">("");
	const [joiningRoomId, setJoiningRoomId] = useState<string | null>(null);
	const [myPartyRoom, setMyPartyRoom] = useState<PartyRoom | null>(null);
	const [myPartyRoomLoading, setMyPartyRoomLoading] = useState(true);
	const [closingMyRoom, setClosingMyRoom] = useState(false);
	const [randomOpen, setRandomOpen] = useState(false);
	const [randomCategory, setRandomCategory] = useState<PartyRoomCategory | "">("");
	const [randomMinAge, setRandomMinAge] = useState("");
	const [randomMaxAge, setRandomMaxAge] = useState("");
	const [randomMinSpeakers, setRandomMinSpeakers] = useState("");
	const [randomMaxSpeakers, setRandomMaxSpeakers] = useState("");
	const [randomLoading, setRandomLoading] = useState(false);
	const [category, setCategory] = useState<VoiceCategory | undefined>();
	const [search, setSearch] = useState("");
	const [loading, setLoading] = useState(true);
	const [categories, setCategories] = useState<VoiceCategory[]>([]);
	const [discoverGender, setDiscoverGender] = useState<"male" | "female" | "any">("any");
	const [discoverMinAge, setDiscoverMinAge] = useState("");
	const [discoverMaxAge, setDiscoverMaxAge] = useState("");
	const [discoveredUsers, setDiscoveredUsers] = useState<DiscoverUser[]>([]);
	const [discoverCursor, setDiscoverCursor] = useState<string | null>(null);
	const [discoverLoading, setDiscoverLoading] = useState(false);
	const [discoverError, setDiscoverError] = useState<string | null>(null);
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
		void getMyPartyRoom()
			.then(({ room }) => setMyPartyRoom(room))
			.catch((error: unknown) => notify(error instanceof Error ? error.message : "Room Saya belum dapat dimuat"))
			.finally(() => setMyPartyRoomLoading(false));
		void getVoiceCategories().then(setCategories).catch(() => setCategories([]));
	}, [notify]);

	async function loadMorePartyRooms() {
		if (!partyRoomCursor || partyRoomsLoading) return;
		setPartyRoomsLoading(true);
		try {
			const result = await listPartyRooms({ cursor: partyRoomCursor });
			setPartyRooms((current) => [...current, ...result.rooms]);
			setPartyRoomCursor(result.nextCursor);
		} catch (error) {
			notify(error instanceof Error ? error.message : "Party room belum dapat dimuat");
		} finally {
			setPartyRoomsLoading(false);
		}
	}

	async function closeMyRoom() {
		if (!myPartyRoom) return;
		setClosingMyRoom(true);
		try {
			await closePartyRoom(myPartyRoom.id);
			setMyPartyRoom(null);
			notify("Party Room ditutup");
		} catch (error) {
			notify(error instanceof Error ? error.message : "Party Room belum dapat ditutup");
		} finally {
			setClosingMyRoom(false);
		}
	}

	async function handleJoinPartyRoom(room: PartyRoom) {
		setJoiningRoomId(room.id);
		try {
			await joinPartyRoom(room.id);
			notify("Berhasil bergabung ke Party Room");
			router.push(`/rooms/${encodeURIComponent(room.id)}`);
		} catch (error) {
			if (error instanceof ApiError && error.code === "ROOM_PASSWORD_REQUIRED") {
				router.push(`/rooms/${encodeURIComponent(room.id)}`);
				return;
			}
			notify(error instanceof Error ? error.message : "Party Room belum dapat dimasuki");
		} finally {
			setJoiningRoomId(null);
		}
	}

	async function startRandomPartyRoom() {
		const parseOptionalInteger = (value: string): number | undefined => value.trim() ? Number(value) : undefined;
		const minAge = parseOptionalInteger(randomMinAge);
		const maxAge = parseOptionalInteger(randomMaxAge);
		const minSpeakers = parseOptionalInteger(randomMinSpeakers);
		const maxSpeakers = parseOptionalInteger(randomMaxSpeakers);
		const numbers = [minAge, maxAge, minSpeakers, maxSpeakers].filter((value): value is number => value !== undefined);
		if (numbers.some((value) => !Number.isInteger(value))) {
			notify("Filter umur dan jumlah speaker harus berupa bilangan bulat");
			return;
		}
		if ((minAge !== undefined && (minAge < 13 || minAge > 100)) || (maxAge !== undefined && (maxAge < 13 || maxAge > 100))) {
			notify("Umur harus berada di antara 13 dan 100 tahun");
			return;
		}
		if ((minSpeakers !== undefined && (minSpeakers < 1 || minSpeakers > 10)) || (maxSpeakers !== undefined && (maxSpeakers < 1 || maxSpeakers > 10))) {
			notify("Jumlah speaker harus berada di antara 1 dan 10");
			return;
		}
		if ((minAge !== undefined && maxAge !== undefined && minAge > maxAge)
			|| (minSpeakers !== undefined && maxSpeakers !== undefined && minSpeakers > maxSpeakers)) {
			notify("Nilai minimum tidak boleh melebihi nilai maksimum");
			return;
		}
		setRandomLoading(true);
		try {
			const { roomId } = await findRandomPartyRoom({
				...(randomCategory ? { category: randomCategory } : {}),
				...(minAge !== undefined ? { minAge } : {}),
				...(maxAge !== undefined ? { maxAge } : {}),
				...(minSpeakers !== undefined ? { minSpeakers } : {}),
				...(maxSpeakers !== undefined ? { maxSpeakers } : {})
			});
			if (!roomId) {
				notify("Belum ada Party Room publik yang cocok dengan filter");
				return;
			}
			try {
				await joinPartyRoom(roomId);
				notify("Berhasil masuk Room Acak");
			} catch (error) {
				if (!(error instanceof ApiError) || error.code !== "ROOM_PASSWORD_REQUIRED") throw error;
				notify("Room Acak ini meminta password sebelum masuk");
			}
			router.push(`/rooms/${encodeURIComponent(roomId)}`);
		} catch (error) {
			notify(error instanceof Error ? error.message : "Room Acak belum dapat dibuka");
		} finally {
			setRandomLoading(false);
		}
	}

	function goToCreatePartyRoom() {
		router.push(myPartyRoom ? `/rooms/${encodeURIComponent(myPartyRoom.id)}` : "/rooms/create");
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
	const visiblePartyRooms = partyRooms
		.filter((room) => !partyCategory || room.category === partyCategory)
		.slice()
		.sort((left, right) => partyRoomTab === "popular"
			? right.listenerCount - left.listenerCount
			: 0);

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
					<button className="party-create-link" type="button" onClick={goToCreatePartyRoom}><Plus size={15} /> {myPartyRoom ? "Room Saya" : "Buat Room"}</button>
				</div>
				<p className="party-room-intro">Ngobrol bareng dengan hingga 10 kursi mikrofon.</p>
				<div className="explore-room-tabs" role="tablist" aria-label="Urutkan Party Room">
					<button type="button" role="tab" aria-selected={partyRoomTab === "for-you"} className={partyRoomTab === "for-you" ? "explore-tab-active" : ""} onClick={() => setPartyRoomTab("for-you")}>Untukmu</button>
					<button type="button" role="tab" aria-selected={partyRoomTab === "popular"} className={partyRoomTab === "popular" ? "explore-tab-active" : ""} onClick={() => setPartyRoomTab("popular")}>Populer</button>
					<button type="button" role="tab" aria-selected={partyRoomTab === "new"} className={partyRoomTab === "new" ? "explore-tab-active" : ""} onClick={() => setPartyRoomTab("new")}>Baru</button>
					<button type="button" role="tab" aria-selected={partyRoomTab === "category"} className={partyRoomTab === "category" ? "explore-tab-active" : ""} onClick={() => setPartyRoomTab("category")}>Kategori</button>
				</div>
				{partyRoomTab === "category" && <div className="explore-category-chips" aria-label="Filter kategori Party Room">
					{(["", "musik", "game", "ngobrol", "edukasi", "lainnya"] as const).map((item) => (
						<button type="button" key={item || "semua"} className={partyCategory === item ? "explore-chip-active" : ""} onClick={() => setPartyCategory(item)}>{item || "Semua"}</button>
					))}
				</div>}
				{myPartyRoomLoading ? <div className="transaction-state">Memeriksa Room Saya...</div> : myPartyRoom && (
					<article className="party-room-card explore-my-room">
						<AvatarInitial name={myPartyRoom.hostName} className="party-room-host-avatar" />
						<div className="party-room-card-info">
							<strong>Room Saya · {myPartyRoom.name}</strong>
							<small>{myPartyRoom.visibility === "locked" ? "Locked" : "Publik"} · {myPartyRoom.category} · {myPartyRoom.listenerCount} pendengar</small>
						</div>
						<div className="party-room-card-actions">
							<Link href={`/rooms/${encodeURIComponent(myPartyRoom.id)}`}>Buka</Link>
							<button type="button" disabled={closingMyRoom} onClick={() => void closeMyRoom()}>{closingMyRoom ? "Menutup..." : "Tutup"}</button>
						</div>
						{myPartyRoom.visibility === "locked" && <PartyRoomInviteControl roomId={myPartyRoom.id} />}
					</article>
				)}
				<div className="party-room-list">
					{partyRoomsLoading && partyRooms.length === 0 ? <div className="transaction-state">Memuat party room...</div>
						: visiblePartyRooms.length === 0 ? <div className="empty-state"><strong>Belum ada party room</strong><small>{partyCategory ? "Coba kategori lain atau buat room baru." : "Buat room publik pertama untuk mulai ngobrol."}</small></div>
							: visiblePartyRooms.map((room) => (
								<article className="party-room-card party-room-discovery-card" key={room.id}>
									<AvatarInitial name={room.hostName} className="party-room-host-avatar" />
									<div className="party-room-card-info">
										<strong>{room.name}</strong>
										<small>oleh {room.hostName}</small>
										<div className="party-room-card-meta">
											<span className="party-room-category-tag">{room.category}</span>
											<span className={room.visibility === "locked" ? "party-room-visibility-locked" : "party-room-visibility-public"}>
												{room.visibility === "locked" ? <><LockKeyhole size={11} /> Locked</> : room.type === "password" ? "Password" : "Publik"}
											</span>
											<span>{room.speakerCount !== undefined ? `${room.speakerCount} speaker` : `${room.seatCount} kursi`} · {room.listenerCount} pendengar</span>
										</div>
										{room.description && <small className="party-room-description">{room.description}</small>}
									</div>
									<button type="button" className="party-room-join-button" disabled={joiningRoomId === room.id} onClick={() => void handleJoinPartyRoom(room)}>
										{joiningRoomId === room.id ? "Masuk..." : "Join"}
									</button>
								</article>
							))}
				</div>
				{partyRoomCursor && <button className="room-leave-button" type="button" disabled={partyRoomsLoading} onClick={() => void loadMorePartyRooms()}>{partyRoomsLoading ? "Memuat..." : "Muat party room lainnya"}</button>}
				<button className="explore-random-fab" type="button" aria-label="Buka filter Room Acak" onClick={() => setRandomOpen(true)}><Plus size={22} /><span>Acak</span></button>
				{randomOpen && <div className="explore-modal-backdrop" role="presentation" onClick={() => setRandomOpen(false)}>
					<section className="party-random-filters explore-random-modal" role="dialog" aria-modal="true" aria-labelledby="random-room-title" onClick={(event) => event.stopPropagation()}>
						<div className="explore-modal-heading"><strong id="random-room-title">Room Acak</strong><button type="button" aria-label="Tutup filter" onClick={() => setRandomOpen(false)}><X size={18} /></button></div>
						<p>Pilih room publik berdasarkan kategori, rentang umur host, dan jumlah speaker.</p>
					<label>Kategori
						<select value={randomCategory} onChange={(event) => setRandomCategory(event.target.value as PartyRoomCategory | "")}>
							<option value="">Semua kategori</option><option value="musik">Musik</option><option value="game">Game</option><option value="ngobrol">Ngobrol</option><option value="edukasi">Edukasi</option><option value="lainnya">Lainnya</option>
						</select>
					</label>
					<div className="party-random-number-row">
						<label>Umur host min<input type="number" min="13" max="100" value={randomMinAge} onChange={(event) => setRandomMinAge(event.target.value)} /></label>
						<label>Umur host maks<input type="number" min="13" max="100" value={randomMaxAge} onChange={(event) => setRandomMaxAge(event.target.value)} /></label>
					</div>
					<div className="party-random-number-row">
						<label>Speaker min<input type="number" min="1" max="10" value={randomMinSpeakers} onChange={(event) => setRandomMinSpeakers(event.target.value)} /></label>
						<label>Speaker maks<input type="number" min="1" max="10" value={randomMaxSpeakers} onChange={(event) => setRandomMaxSpeakers(event.target.value)} /></label>
					</div>
						<button type="button" disabled={randomLoading} onClick={() => void startRandomPartyRoom()}>{randomLoading ? "Mencari..." : "Cari & masuk Room Acak"}</button>
					</section>
				</div>}
			</section>
			<label className="search-box"><Search size={15} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Cari room atau topik" /></label>
			<div className="filter-row"><button className={category === undefined ? "filter-active" : ""} onClick={() => { setCategory(undefined); void refreshRooms(undefined); }}>Semua</button>{categories.map((item) => <button key={item} className={category === item ? "filter-active" : ""} onClick={() => { setCategory(item); void refreshRooms(item); }}>{item}</button>)}</div>
			<button className="create-room-card" onClick={goToCreatePartyRoom}>
				<span className="create-icon">
					<Plus size={21} />
				</span>
				<span>
					<strong>Buat Party Room</strong>
					<small>10 kursi mikrofon, chat, dan daftar peserta</small>
				</span>
				<span aria-hidden="true">›</span>
			</button>
			<div className="section-row">
				<h2>Voice Room</h2>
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
						<AvatarInitial name={profile.displayName} photoURL={profile.photoURL} className="profile-avatar avatar-sm" />
						<span className="discover-user-copy">
							<strong>{profile.displayName}</strong>
							<GenderAgeBadge gender={profile.gender} age={profile.age} />
							<small>{profile.bio || " "}</small>
						</span>
						<button type="button" onClick={() => void handleStartChat(profile)}>Chat</button>
						<button type="button" onClick={() => void handleAddFriend(profile)}>Tambah</button>
					</article>)}
				</div>}
				{discoverCursor && <button className="room-leave-button" type="button" disabled={discoverLoading} onClick={() => void applyDiscovery(discoverCursor)}>Muat lainnya</button>}
			</section>
		</>
	);
}
