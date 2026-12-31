import { auth, firebaseAppCheck } from "./firebase";
import { getAppCheckHeaders } from "./appCheck";

export class ApiError extends Error {
  status: number;
  roomId?: string;
  code?: string;

  constructor(message: string, status: number, roomId?: string, code?: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.roomId = roomId;
    this.code = code;
  }
}

export interface ApiWallet {
  userId: string;
  giftCredit: number;
  piAsset: string;
  withdrawableReward: number;
  updatedAt?: unknown;
}

export type LedgerType = "gift_credit" | "reward" | "pi_asset";
export type LedgerDirection = "credit" | "debit";

export interface ApiLedgerEntry {
  id: string;
  type: LedgerType;
  direction: LedgerDirection;
  amount: number | string;
  createdAt: string;
  metadata: Record<string, unknown> | null;
}

export type GiftId = "love" | "flower" | "crown" | "star" | "diamond" | "rocket";

export interface SendGiftInput {
  receiverId: string;
  giftId: GiftId;
  quantity: number;
  message?: string;
  idempotencyKey: string;
}

export interface SendGiftResponse {
  ok: true;
  giftId: GiftId;
  quantity: number;
  total: number;
  senderBalance: number;
  receiverId: string;
  idempotencyKey: string;
}

export type WithdrawalMethod = "pi_wallet" | "bank_transfer";
export type WithdrawalStatus = "pending" | "approved" | "rejected";

export interface WithdrawalRequest {
  id: string;
  userId: string;
  amount: number;
  method: WithdrawalMethod;
  accountRefMasked: string;
  status: WithdrawalStatus;
  createdAt?: unknown;
  updatedAt?: unknown;
  reason?: string | null;
  idempotencyKey?: string;
}

export interface RequestWithdrawalInput {
  amount: number;
  method: WithdrawalMethod;
  accountRef: string;
  idempotencyKey: string;
}

export interface RequestWithdrawalResponse {
  ok: true;
  requestId: string;
  status: "pending";
  remainingReward: number;
}

export interface MyProfileResponse {
  user: {
    uid?: string;
    role?: "user" | "admin";
    displayName?: string;
    username?: string;
    photoURL?: string;
    bio?: string;
    country?: string;
    language?: string;
    createdAt?: unknown;
  };
  wallet: ApiWallet | null;
}

export interface ServicesStatus {
  pi: { enabled: boolean; stub: true };
  livekit: { enabled: boolean; stub: true };
  notifications: { enabled: boolean; stub: true };
}

export type VoiceCategory = "musik" | "game" | "ngobrol" | "edukasi" | "lainnya" | "music" | "chat" | "random" | "other";

export interface VoiceRoom {
  id: string;
  name: string;
  topic: string;
  category: VoiceCategory;
  hostId: string;
  hostName: string;
  listenerCount: number;
  isLive: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface CreateRoomInput {
  name: string;
  topic: string;
  category: VoiceCategory;
}

export type PartyRoomCategory = "musik" | "game" | "ngobrol" | "edukasi" | "lainnya";
export type PartyRoomType = "public" | "private" | "password";
export type PartyRoomVisibility = "public" | "locked";
export type PartyRoomRole = "host" | "moderator" | "speaker" | "listener";
export type PartySeatStatus = "empty" | "occupied" | "locked";

export interface PartyRoom {
  id: string;
  name: string;
  description: string;
  category: PartyRoomCategory;
  type: PartyRoomType;
  visibility: PartyRoomVisibility;
  hostId: string;
  hostName: string;
  seatCount: 10;
  speakerCount?: number;
  listenerCount: number;
  isLive: boolean;
  rules?: string;
  welcomeMessage?: string;
  announcement?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PartyRoomSeat {
  seatNumber: number;
  userId?: string;
  userName?: string;
  status: PartySeatStatus;
  micEnabled: boolean;
  locked?: boolean;
  canTake?: boolean;
  canLock?: boolean;
  canMute?: boolean;
  canKick?: boolean;
  joinedAt?: unknown;
}

export interface PartyRoomMember {
  uid: string;
  role: PartyRoomRole;
  userName?: string;
  micEnabled?: boolean;
  actingHost?: boolean;
  joinedAt?: unknown;
}

export interface PartyRoomMessage {
  id: string;
  senderId: string;
  senderName: string;
  text: string;
  createdAt?: unknown;
}

export interface PartyRoomMessagesPage {
  messages: PartyRoomMessage[];
  nextCursor: string | null;
}

export interface PartyMicRequest {
  uid: string;
  userName: string;
  status: "pending" | "approved" | "rejected";
  requestedAt?: unknown;
}

export interface PartyRoomDetail {
  room: PartyRoom;
  seats: PartyRoomSeat[];
  members: PartyRoomMember[];
  availableSeats: number;
  micRequests: PartyMicRequest[];
  inviteStatus?: "pending" | "accepted";
}

export interface PartyRoomInvite {
  uid: string;
  status: "pending" | "accepted" | "declined" | "expired" | "revoked";
  createdAt?: unknown;
  expiresAt?: unknown;
}

export interface PartyRoomsPage {
  rooms: PartyRoom[];
  nextCursor: string | null;
}

export interface CreatePartyRoomInput {
  name: string;
  description?: string;
  category: PartyRoomCategory;
  type?: PartyRoomType;
  visibility?: PartyRoomVisibility;
  password?: string;
  rules?: string;
  welcomeMessage?: string;
  announcement?: string;
}

export interface MatchStatus {
  status: "waiting" | "matched" | "idle";
  roomId?: string;
  profileIncomplete?: boolean;
}

export interface ChatThread {
  id: string;
  participants: string[];
  lastMessage: string;
  lastMessageAt?: unknown;
  createdAt?: unknown;
  otherUserName?: string;
  otherUserPhotoURL?: string;
  otherUserGender?: ProfileGender | null;
  otherUserAge?: number | null;
}

export interface ChatMessage {
  id: string;
  senderId: string;
  text: string;
  createdAt?: unknown;
}

export interface ChatMessagesPage {
  messages: ChatMessage[];
  nextCursor: string | null;
}

export interface ChatThreadsPage {
  threads: ChatThread[];
  nextCursor: string | null;
}

export interface ChavodaEvent {
  id: string;
  title: string;
  description: string;
  startAt: string | unknown;
  endAt: string | unknown;
  bannerEmoji: string;
  isActive: boolean;
  capacity?: number | null;
  createdAt?: unknown;
}

export interface RoomTokenResponse {
  stub: boolean;
  token?: string;
  url?: string;
  message: string;
}

export interface NotificationItem {
  id: string;
  userId: string;
  title: string;
  body: string;
  type?: string;
  data: Record<string, unknown> | null;
  read: boolean;
  createdAt?: unknown;
}

export interface RewardRule {
  id: "gift_received" | "room_activity" | "daily_login";
  title: string;
  description: string;
  reward: number;
}

export type LeaderboardPeriod = "weekly" | "monthly" | "yearly";

export interface LeaderboardEntry {
  rank: number;
  uid: string;
  displayName: string;
  photoURL: string;
  score: number;
}

export interface EnsureProfileResponse {
  created: boolean;
  uid: string;
}

export interface UserSearchResult {
  uid: string;
  displayName: string;
  photoURL: string;
}

export type ProfileGender = "male" | "female" | "other";
export type MatchGenderPreference = "male" | "female" | "any";

export interface AgeRange {
  min: number;
  max: number;
}

export interface UserProfile {
  uid: string;
  displayName: string;
  username: string;
  photoURL: string;
  bio: string;
  statusMessage?: string;
  interests?: string[];
  gender: ProfileGender | null;
  birthYear: number | null;
  createdAt?: unknown;
  ageRangePreference: AgeRange | null;
  genderPreference: MatchGenderPreference | null;
  isDiscoverable: boolean;
}

export interface DiscoverFilters {
  gender?: "male" | "female" | "any";
  minAge?: number;
  maxAge?: number;
  limit?: number;
  cursor?: string;
  q?: string;
}

export interface DiscoverUser extends UserSearchResult {
  gender: ProfileGender | null;
  age: number | null;
  bio: string;
}

export interface UpdateUserProfileInput {
  displayName?: string;
  username?: string;
  country?: string;
  language?: string;
  gender?: ProfileGender | null;
  birthYear?: number | null;
  ageRangePreference?: AgeRange | null;
  genderPreference?: MatchGenderPreference | null;
  bio?: string;
  statusMessage?: string;
  interests?: string[];
  isDiscoverable?: boolean;
}

export interface UpdateProfileInput {
  displayName: string;
  username: string;
  bio?: string;
  country?: string;
  language?: string;
}

export interface CreateEventInput {
  title: string;
  description: string;
  startAt: string;
  endAt: string;
  bannerEmoji: string;
  isActive: boolean;
  capacity?: number | null;
}

export interface EventParticipant {
  uid: string;
  displayName: string;
  photoURL: string;
  checkedIn?: boolean;
}

export interface EventParticipantsResponse {
  count: number;
  joined: boolean;
  checkedIn?: boolean;
  participants: EventParticipant[];
  nextCursor?: string | null;
}

export interface GiftCatalogItem {
  id: GiftId;
  name: string;
  priceCredit: number;
}

export interface FriendProfile {
  uid: string;
  displayName: string;
  photoURL: string;
  gender?: ProfileGender | null;
  age?: number | null;
  bio?: string;
}

export interface FriendRequest {
  id: string;
  fromUid: string;
  toUid: string;
  status: "pending" | "accepted" | "rejected";
  createdAt?: unknown;
  respondedAt?: unknown;
}

export interface FriendsResponse {
  friends: FriendProfile[];
  incoming: FriendRequest[];
  outgoing: FriendRequest[];
}

export interface AdminUser {
  uid: string;
  displayName: string;
  username: string;
  role: "user" | "admin";
  accountStatus: string;
  createdAt?: unknown;
}

export interface AdminAuditLog {
  id: string;
  actorUid: string;
  action: string;
  targetType: string;
  targetId: string;
  createdAt?: unknown;
}

export interface AdminPage<T> {
  items: T[];
  nextCursor: string | null;
}

export async function apiFetch<T>(path: string, options: RequestInit = {}): Promise<T> {
  if (!auth) {
    throw new Error("Firebase is not configured.");
  }

  const user = auth.currentUser;
  if (!user) {
    throw new Error("Authentication required.");
  }

  const token = await user.getIdToken();
  const baseUrl = process.env.NEXT_PUBLIC_BACKEND_URL ?? "http://localhost:8080";
  const method = (options.method ?? "GET").toUpperCase();
  let response: Response;

  async function sendRequest(): Promise<Response> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15_000);
    try {
      const requestUrl = `${baseUrl}${path}`;
      const appCheckHeaders = await getAppCheckHeaders(
        firebaseAppCheck,
        baseUrl,
        requestUrl
      );
      return await fetch(requestUrl, {
        ...options,
        signal: controller.signal,
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
          ...appCheckHeaders,
          ...(options.headers ?? {}),
        },
      });
    } finally {
      clearTimeout(timeout);
    }
  }

  try {
    response = await sendRequest();
  } catch {
    if (method === "GET") {
      try {
        response = await sendRequest();
      } catch {
        throw new ApiError("Tidak dapat terhubung ke server. Coba lagi.", 0);
      }
    } else {
      throw new ApiError("Permintaan gagal. Coba lagi.", 0);
    }
  }

  const body = await response.json().catch(() => null) as T | { error?: string } | null;
  if (!response.ok) {
    if (response.status === 429) {
      throw new ApiError("Terlalu banyak permintaan, coba lagi sebentar", 429);
    }
    const errorMessage = body && typeof body === "object" && "error" in body
      ? body.error ?? `Request failed with status ${response.status}`
      : `Request failed with status ${response.status}`;
    const roomId = body && typeof body === "object" && "roomId" in body && typeof body.roomId === "string"
      ? body.roomId
      : undefined;
    const code = body && typeof body === "object" && "code" in body && typeof body.code === "string"
      ? body.code
      : undefined;
    throw new ApiError(errorMessage, response.status, roomId, code);
  }

  return body as T;
}

export async function ensureProfile(): Promise<EnsureProfileResponse> {
  return apiFetch<EnsureProfileResponse>("/api/auth/profile", {
    method: "POST",
    body: "{}",
  });
}

export async function getMyWallet(): Promise<ApiWallet | null> {
  try {
    return await apiFetch<ApiWallet>("/api/wallet/me", { method: "GET" });
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) {
      return null;
    }
    throw error;
  }
}

export async function getMyLedger(limit = 20): Promise<ApiLedgerEntry[]> {
  const entries = await apiFetch<ApiLedgerEntry[]>(`/api/wallet/ledger?limit=${encodeURIComponent(String(limit))}`, {
    method: "GET",
  });
  return Array.isArray(entries) ? entries : [];
}

export async function getLeaderboard(period: LeaderboardPeriod, limit = 20): Promise<LeaderboardEntry[]> {
  const entries = await apiFetch<LeaderboardEntry[]>(`/api/leaderboard?period=${encodeURIComponent(period)}&limit=${limit}`, { method: "GET" });
  return Array.isArray(entries) ? entries : [];
}

export async function getMyLeaderboardRank(period: LeaderboardPeriod): Promise<LeaderboardEntry | null> {
  return apiFetch<LeaderboardEntry | null>(`/api/leaderboard/me?period=${encodeURIComponent(period)}`, { method: "GET" });
}

export async function getNotifications(): Promise<NotificationItem[]> {
  const entries = await apiFetch<NotificationItem[]>("/api/notifications", { method: "GET" });
  return Array.isArray(entries) ? entries : [];
}

export async function getUnreadNotificationCount(): Promise<number> {
  const result = await apiFetch<{ count: number }>("/api/notifications/unread-count", { method: "GET" });
  return Number.isSafeInteger(result.count) && result.count >= 0 ? result.count : 0;
}

export async function markNotificationRead(id: string): Promise<{ ok: true }> {
  return apiFetch<{ ok: true }>(`/api/notifications/${encodeURIComponent(id)}/read`, { method: "POST", body: "{}" });
}

export async function markAllNotificationsRead(): Promise<{ ok: true }> {
  return apiFetch<{ ok: true }>("/api/notifications/read-all", { method: "POST", body: "{}" });
}

export async function getRewardRules(): Promise<RewardRule[]> {
  const rules = await apiFetch<RewardRule[]>("/api/reward/rules", { method: "GET" });
  return Array.isArray(rules) ? rules : [];
}

export async function getPiStatus(): Promise<{ enabled: boolean; stub: boolean }> {
  const status = await apiFetch<{ enabled: boolean; stub: boolean }>("/api/pi/status", { method: "GET" });
  return status;
}

export async function createPiPayment(input: { amount: string; memo: string; idempotencyKey: string }): Promise<{
  paymentId: string;
  status: string;
  amount: string;
  stub: false;
  paymentUrl?: string;
  qrCodeUrl?: string;
  deepLink?: string;
  instruction?: string;
}> {
  return apiFetch<{
    paymentId: string;
    status: string;
    amount: string;
    stub: false;
    paymentUrl?: string;
    qrCodeUrl?: string;
    deepLink?: string;
    instruction?: string;
  }>("/api/pi/payment", { method: "POST", body: JSON.stringify(input) });
}

export async function verifyPiPayment(paymentId: string): Promise<{ status: string; amount: string; stub: false; ledgerCredited: boolean }> {
  return apiFetch<{ status: string; amount: string; stub: false; ledgerCredited: boolean }>("/api/pi/verify", { method: "POST", body: JSON.stringify({ paymentId }) });
}

export async function getLivekitStatus(): Promise<{ enabled: boolean; stub: true }> {
  const status = await getServicesStatus();
  return status.livekit;
}

export async function getServicesStatus(): Promise<ServicesStatus> {
  return apiFetch<ServicesStatus>("/api/services/status", { method: "GET" });
}

export async function getMyProfile(): Promise<MyProfileResponse> {
  return apiFetch<MyProfileResponse>("/api/users/me", { method: "GET" });
}

export async function getMyUserProfile(): Promise<UserProfile> {
  return apiFetch<UserProfile>("/api/user/me", { method: "GET" });
}

export async function updateMyUserProfile(input: UpdateUserProfileInput): Promise<UserProfile> {
  return apiFetch<UserProfile>("/api/user/me", {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

export async function updateMyProfile(input: UpdateProfileInput): Promise<{ ok: true }> {
  return apiFetch<{ ok: true }>("/api/users/profile", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function searchUsers(query: string): Promise<UserSearchResult[]> {
  const entries = await apiFetch<UserSearchResult[]>(`/api/users/search?q=${encodeURIComponent(query)}`, { method: "GET" });
  return Array.isArray(entries) ? entries : [];
}

export async function requestWithdraw(input: RequestWithdrawalInput): Promise<RequestWithdrawalResponse> {
  return apiFetch<RequestWithdrawalResponse>("/api/reward/withdraw", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function getMyWithdrawals(): Promise<WithdrawalRequest[]> {
  const entries = await apiFetch<WithdrawalRequest[]>("/api/reward/withdrawals/me", { method: "GET" });
  return Array.isArray(entries) ? entries : [];
}

export async function listAllWithdrawals(status?: WithdrawalStatus): Promise<WithdrawalRequest[]> {
  const query = status ? `?status=${encodeURIComponent(status)}` : "";
  const entries = await apiFetch<WithdrawalRequest[]>(`/api/reward/withdrawals${query}`, { method: "GET" });
  return Array.isArray(entries) ? entries : [];
}

export async function approveWithdrawal(id: string): Promise<{ ok: true; requestId: string; status: "approved" }> {
  return apiFetch(`/api/reward/withdrawals/${encodeURIComponent(id)}/approve`, { method: "POST", body: "{}" });
}

export async function rejectWithdrawal(id: string, reason?: string): Promise<{ ok: true; requestId: string; status: "rejected" }> {
  return apiFetch(`/api/reward/withdrawals/${encodeURIComponent(id)}/reject`, {
    method: "POST",
    body: JSON.stringify({ reason }),
  });
}

export async function listRooms(category?: VoiceCategory): Promise<VoiceRoom[]> {
  const query = category ? `?category=${encodeURIComponent(category)}` : "";
  const rooms = await apiFetch<VoiceRoom[]>(`/api/voice/rooms${query}`, { method: "GET" });
  return Array.isArray(rooms) ? rooms : [];
}

export async function createRoom(input: CreateRoomInput): Promise<VoiceRoom> {
  return apiFetch<VoiceRoom>("/api/voice/rooms", { method: "POST", body: JSON.stringify(input) });
}

export async function getRoom(id: string): Promise<VoiceRoom> {
  return apiFetch<VoiceRoom>(`/api/voice/rooms/${encodeURIComponent(id)}`, { method: "GET" });
}

export async function joinRoom(id: string): Promise<VoiceRoom> {
  return apiFetch<VoiceRoom>(`/api/voice/rooms/${encodeURIComponent(id)}/join`, { method: "POST", body: "{}" });
}

export async function leaveRoom(id: string): Promise<VoiceRoom> {
  return apiFetch<VoiceRoom>(`/api/voice/rooms/${encodeURIComponent(id)}/leave`, {
    method: "POST",
    body: "{}",
  });
}

export async function heartbeatRoom(id: string): Promise<{ ok: true; awarded: boolean; durationMinutes: number }> {
  return apiFetch(`/api/voice/rooms/${encodeURIComponent(id)}/heartbeat`, {
    method: "POST",
    body: "{}",
  });
}

export async function getRoomToken(id: string): Promise<RoomTokenResponse> {
  return apiFetch<RoomTokenResponse>(`/api/voice/rooms/${encodeURIComponent(id)}/token`, { method: "GET" });
}

export interface ListPartyRoomsInput {
  cursor?: string;
  category?: PartyRoomCategory;
  excludeMine?: boolean;
}

export async function listPartyRooms(input?: string | ListPartyRoomsInput): Promise<PartyRoomsPage> {
  const options = typeof input === "string" ? { cursor: input } : input ?? {};
  const params = new URLSearchParams();
  if (options.cursor) params.set("cursor", options.cursor);
  if (options.category) params.set("category", options.category);
  params.set("excludeMine", String(options.excludeMine !== false));
  const queryString = params.toString();
  const query = queryString ? `?${queryString}` : "";
  const result = await apiFetch<PartyRoomsPage>(`/api/party-rooms${query}`, { method: "GET" });
  return {
    rooms: Array.isArray(result.rooms) ? result.rooms : [],
    nextCursor: typeof result.nextCursor === "string" ? result.nextCursor : null
  };
}

export async function getMyPartyRoom(): Promise<{ room: PartyRoom | null }> {
  return apiFetch("/api/party-rooms/mine", { method: "GET" });
}

export interface RandomPartyRoomFilters {
  category?: PartyRoomCategory;
  minAge?: number;
  maxAge?: number;
  minSpeakers?: number;
  maxSpeakers?: number;
}

export async function findRandomPartyRoom(filters: RandomPartyRoomFilters = {}): Promise<{ roomId: string | null }> {
  return apiFetch("/api/party-rooms/random", { method: "POST", body: JSON.stringify(filters) });
}

export async function getMyPartyRoomInvites(): Promise<Array<{
  roomId: string;
  roomName: string;
  hostId: string;
  hostName: string;
  expiresAt: unknown;
}>> {
  const response = await apiFetch<{ invites?: Array<{
    roomId: string;
    roomName: string;
    hostId: string;
    hostName: string;
    expiresAt: unknown;
  }> }>("/api/party-rooms/invites/me", { method: "GET" });
  return Array.isArray(response.invites) ? response.invites : [];
}

export async function createPartyRoom(input: CreatePartyRoomInput): Promise<PartyRoom> {
  return apiFetch<PartyRoom>("/api/party-rooms", { method: "POST", body: JSON.stringify(input) });
}

export async function getPartyRoom(id: string): Promise<PartyRoomDetail> {
  return apiFetch<PartyRoomDetail>(`/api/party-rooms/${encodeURIComponent(id)}`, { method: "GET" });
}

export async function takePartyRoomSeat(id: string, seatNumber: number): Promise<{
  ok: true;
  seatNumber: number;
  role: PartyRoomRole;
  alreadyTaken: boolean;
}> {
  return apiFetch(`/api/party-rooms/${encodeURIComponent(id)}/seats/${seatNumber}/take`, {
    method: "POST",
    body: "{}"
  });
}

export async function setPartyRoomLocked(id: string, locked: boolean): Promise<{
  ok: true;
  roomId: string;
  visibility: PartyRoomVisibility;
}> {
  return apiFetch(`/api/party-rooms/${encodeURIComponent(id)}/lock`, {
    method: "POST",
    body: JSON.stringify({ locked })
  });
}

export async function getPartyRoomMessages(id: string, cursor?: string): Promise<PartyRoomMessagesPage> {
  const suffix = cursor ? `?cursor=${encodeURIComponent(cursor)}` : "";
  const response = await apiFetch<{ messages?: PartyRoomMessage[]; nextCursor?: string | null }>(
    `/api/party-rooms/${encodeURIComponent(id)}/messages${suffix}`,
    { method: "GET" }
  );
  return {
    messages: Array.isArray(response.messages) ? response.messages : [],
    nextCursor: typeof response.nextCursor === "string" ? response.nextCursor : null
  };
}

export async function sendPartyRoomMessage(id: string, text: string): Promise<PartyRoomMessage> {
  const response = await apiFetch<{ message: PartyRoomMessage }>(
    `/api/party-rooms/${encodeURIComponent(id)}/messages`,
    { method: "POST", body: JSON.stringify({ text }) }
  );
  return response.message;
}

export async function joinPartyRoom(id: string, password?: string): Promise<{ room: PartyRoom; alreadyJoined: boolean }> {
  return apiFetch(`/api/party-rooms/${encodeURIComponent(id)}/join`, {
    method: "POST",
    body: JSON.stringify(password === undefined ? {} : { password })
  });
}

export async function leavePartyRoom(id: string): Promise<{ ok: true; listenerCount: number }> {
  return apiFetch(`/api/party-rooms/${encodeURIComponent(id)}/leave`, { method: "POST", body: "{}" });
}

export async function setPartyRoomSelfMic(id: string, micEnabled: boolean): Promise<{ ok: true; seatNumber: number; micEnabled: boolean }> {
  return apiFetch(`/api/party-rooms/${encodeURIComponent(id)}/me/mic`, {
    method: "POST",
    body: JSON.stringify({ micEnabled })
  });
}

export async function requestPartyRoomMic(id: string): Promise<{ request: PartyMicRequest; queued: boolean; alreadyRequested: boolean }> {
  return apiFetch(`/api/party-rooms/${encodeURIComponent(id)}/mic-request`, { method: "POST", body: "{}" });
}

export async function approvePartyRoomMic(id: string, uid: string): Promise<{ ok: true; uid: string; seatNumber: number; role: "speaker" }> {
  return apiFetch(`/api/party-rooms/${encodeURIComponent(id)}/mic-requests/${encodeURIComponent(uid)}/approve`, {
    method: "POST",
    body: "{}"
  });
}

export async function rejectPartyRoomMic(id: string, uid: string): Promise<{ ok: true; uid: string; status: "rejected" }> {
  return apiFetch(`/api/party-rooms/${encodeURIComponent(id)}/mic-requests/${encodeURIComponent(uid)}/reject`, {
    method: "POST",
    body: "{}"
  });
}

export async function setPartyRoomSeatLocked(id: string, seatNumber: number, locked: boolean): Promise<{ ok: true; seatNumber: number; status: "occupied" | "locked" | "empty" }> {
  return apiFetch(`/api/party-rooms/${encodeURIComponent(id)}/seats/${seatNumber}/lock`, {
    method: "POST",
    body: JSON.stringify({ locked })
  });
}

export async function setPartyRoomSeatMuted(id: string, seatNumber: number, muted: boolean): Promise<{ ok: true; seatNumber: number; micEnabled: boolean }> {
  return apiFetch(`/api/party-rooms/${encodeURIComponent(id)}/seats/${seatNumber}/mute`, {
    method: "POST",
    body: JSON.stringify({ muted })
  });
}

export async function muteAllPartyRoomSpeakers(id: string): Promise<{ ok: true; mutedCount: number }> {
  return apiFetch(`/api/party-rooms/${encodeURIComponent(id)}/seats/mute-all`, {
    method: "POST",
    body: "{}"
  });
}

export async function kickPartyRoomMember(id: string, uid: string, options: { ban?: boolean; reason?: string } = {}): Promise<{ ok: true; uid: string; banned: boolean }> {
  return apiFetch(`/api/party-rooms/${encodeURIComponent(id)}/members/${encodeURIComponent(uid)}/kick`, {
    method: "POST",
    body: JSON.stringify(options)
  });
}

export async function appointPartyRoomModerator(id: string, uid: string): Promise<{ ok: true; uid: string; role: "moderator" }> {
  return apiFetch(`/api/party-rooms/${encodeURIComponent(id)}/moderators`, {
    method: "POST",
    body: JSON.stringify({ uid })
  });
}

export async function removePartyRoomModerator(id: string, uid: string): Promise<{ ok: true; uid: string; role: "speaker" | "listener" }> {
  return apiFetch(`/api/party-rooms/${encodeURIComponent(id)}/moderators/${encodeURIComponent(uid)}`, {
    method: "DELETE"
  });
}

export async function inviteToPartyRoom(id: string, target: string): Promise<{ ok: true; uid: string; status: "pending"; expiresAt: unknown }> {
  return apiFetch(`/api/party-rooms/${encodeURIComponent(id)}/invites`, {
    method: "POST",
    body: JSON.stringify({ targetChavodaId: target })
  });
}

export async function getPartyRoomInvites(id: string): Promise<PartyRoomInvite[]> {
  const response = await apiFetch<{ invites?: PartyRoomInvite[] }>(`/api/party-rooms/${encodeURIComponent(id)}/invites`, { method: "GET" });
  return Array.isArray(response.invites) ? response.invites : [];
}

export async function acceptPartyRoomInvite(id: string): Promise<{ ok: true; roomId: string; status: "accepted" }> {
  return apiFetch(`/api/party-rooms/${encodeURIComponent(id)}/invites/accept`, { method: "POST", body: "{}" });
}

export async function declinePartyRoomInvite(id: string): Promise<{ ok: true; roomId: string; status: "declined" }> {
  return apiFetch(`/api/party-rooms/${encodeURIComponent(id)}/invites/decline`, { method: "POST", body: "{}" });
}

export async function revokePartyRoomInvite(id: string, uid: string): Promise<{ ok: true; uid: string; status: "revoked" }> {
  return apiFetch(`/api/party-rooms/${encodeURIComponent(id)}/invites/${encodeURIComponent(uid)}/revoke`, { method: "POST", body: "{}" });
}

export async function closePartyRoom(id: string): Promise<{ ok: true; id: string; isLive: false }> {
  return apiFetch(`/api/party-rooms/${encodeURIComponent(id)}/close`, { method: "POST", body: "{}" });
}

export async function joinMatch(preferences?: {
  genderPreference?: MatchGenderPreference;
  ageRange?: AgeRange | null;
}): Promise<MatchStatus> {
  return apiFetch<MatchStatus>("/api/match/join", { method: "POST", body: JSON.stringify(preferences ?? {}) });
}

export async function getMatchStatus(): Promise<MatchStatus> {
  return apiFetch<MatchStatus>("/api/match/status", { method: "GET" });
}

export async function leaveMatch(): Promise<{ ok: true; status: "idle" }> {
  return apiFetch<{ ok: true; status: "idle" }>("/api/match/leave", { method: "POST", body: "{}" });
}

export async function getChatThreads(cursor?: string, limit = 20): Promise<ChatThreadsPage> {
  const query = new URLSearchParams({ limit: String(limit) });
  if (cursor) query.set("cursor", cursor);
  const result = await apiFetch<{ threads?: ChatThread[]; nextCursor?: string | null }>(`/api/chat/threads?${query}`, { method: "GET" });
  return {
    threads: Array.isArray(result.threads) ? result.threads : [],
    nextCursor: typeof result.nextCursor === "string" ? result.nextCursor : null
  };
}

export async function createChatThread(otherUserId: string): Promise<ChatThread> {
  return apiFetch<ChatThread>("/api/chat/threads", { method: "POST", body: JSON.stringify({ otherUserId }) });
}

export async function getThreadMessages(threadId: string, cursor?: string, limit = 50): Promise<ChatMessagesPage> {
  const query = new URLSearchParams({ limit: String(limit) });
  if (cursor) query.set("cursor", cursor);
  const result = await apiFetch<{ messages?: ChatMessage[]; nextCursor?: string | null }>(
    `/api/chat/threads/${encodeURIComponent(threadId)}/messages?${query}`,
    { method: "GET" }
  );
  return {
    messages: Array.isArray(result.messages) ? result.messages : [],
    nextCursor: typeof result.nextCursor === "string" ? result.nextCursor : null
  };
}

export async function sendChatMessage(threadId: string, text: string): Promise<ChatMessage> {
  return apiFetch<ChatMessage>(`/api/chat/threads/${encodeURIComponent(threadId)}/messages`, { method: "POST", body: JSON.stringify({ text }) });
}

export async function registerDeviceToken(token: string): Promise<{ ok: true }> {
  return apiFetch<{ ok: true }>("/api/notifications/device-token", {
    method: "POST",
    body: JSON.stringify({ token, platform: "web", userAgent: navigator.userAgent })
  });
}

export async function unregisterDeviceToken(token: string): Promise<{ ok: true }> {
  return apiFetch<{ ok: true }>("/api/notifications/device-token", {
    method: "DELETE",
    body: JSON.stringify({ token })
  });
}

export async function getEvents(): Promise<ChavodaEvent[]> {
  const events = await apiFetch<ChavodaEvent[]>("/api/events", { method: "GET" });
  return Array.isArray(events) ? events : [];
}

export async function getEvent(id: string): Promise<ChavodaEvent> {
  return apiFetch<ChavodaEvent>(`/api/events/${encodeURIComponent(id)}`, { method: "GET" });
}

export async function createEvent(input: CreateEventInput): Promise<ChavodaEvent> {
  return apiFetch<ChavodaEvent>("/api/events", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function updateEvent(id: string, input: Partial<CreateEventInput>): Promise<{ ok: true; id: string }> {
  return apiFetch<{ ok: true; id: string }>(`/api/events/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

export async function getAdminEvents(limit = 20, cursor?: string): Promise<AdminPage<ChavodaEvent>> {
  const params = new URLSearchParams({ limit: String(limit) });
  if (cursor) params.set("cursor", cursor);
  const result = await apiFetch<AdminPage<ChavodaEvent>>(`/api/events/admin/list?${params}`, { method: "GET" });
  return { items: Array.isArray(result.items) ? result.items : [], nextCursor: typeof result.nextCursor === "string" ? result.nextCursor : null };
}

export async function deleteEvent(id: string): Promise<{ ok: true; id: string }> {
  return apiFetch<{ ok: true; id: string }>(`/api/events/${encodeURIComponent(id)}`, { method: "DELETE" });
}

export async function joinEvent(id: string): Promise<{ ok: true; joined: true; eventId: string; uid: string }> {
  return apiFetch(`/api/events/${encodeURIComponent(id)}/join`, { method: "POST", body: "{}" });
}

export async function leaveEvent(id: string): Promise<{ ok: true; joined: false; eventId: string; uid: string }> {
  return apiFetch(`/api/events/${encodeURIComponent(id)}/leave`, { method: "POST", body: "{}" });
}

export async function getEventParticipants(id: string, cursor?: string, limit = 20): Promise<EventParticipantsResponse> {
  const params = new URLSearchParams({ limit: String(limit) });
  if (cursor) params.set("cursor", cursor);
  return apiFetch(`/api/events/${encodeURIComponent(id)}/participants?${params}`, { method: "GET" });
}

export async function checkInEvent(id: string): Promise<{ ok: true; checkedIn: true; eventId: string }> {
  return apiFetch(`/api/events/${encodeURIComponent(id)}/check-in`, { method: "POST", body: "{}" });
}

export async function getVoiceCategories(): Promise<VoiceCategory[]> {
  const categories = await apiFetch<VoiceCategory[]>("/api/voice/categories", { method: "GET" });
  return Array.isArray(categories) ? categories : [];
}

export async function sendGift(input: SendGiftInput): Promise<SendGiftResponse> {
  return apiFetch<SendGiftResponse>("/api/gift/send", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function getGiftCatalog(): Promise<GiftCatalogItem[]> {
  const gifts = await apiFetch<GiftCatalogItem[]>("/api/gift/catalog", { method: "GET" });
  return Array.isArray(gifts) ? gifts : [];
}

export async function getFriends(filters?: Pick<DiscoverFilters, "gender" | "minAge" | "maxAge">): Promise<FriendsResponse> {
  const query = new URLSearchParams();
  if (filters?.gender) query.set("gender", filters.gender);
  if (filters?.minAge !== undefined) query.set("minAge", String(filters.minAge));
  if (filters?.maxAge !== undefined) query.set("maxAge", String(filters.maxAge));
  const suffix = query.size > 0 ? `?${query.toString()}` : "";
  return apiFetch<FriendsResponse>(`/api/friends${suffix}`, { method: "GET" });
}

export async function discoverUsers(filters: DiscoverFilters = {}): Promise<{ users: DiscoverUser[]; nextCursor: string | null }> {
  const query = new URLSearchParams();
  if (filters.gender) query.set("gender", filters.gender);
  if (filters.minAge !== undefined) query.set("minAge", String(filters.minAge));
  if (filters.maxAge !== undefined) query.set("maxAge", String(filters.maxAge));
  if (filters.limit !== undefined) query.set("limit", String(filters.limit));
  if (filters.cursor) query.set("cursor", filters.cursor);
  if (filters.q) query.set("q", filters.q);
  return apiFetch(`/api/users/discover?${query.toString()}`, { method: "GET" });
}

export async function getPublicUserProfile(uid: string): Promise<DiscoverUser> {
  return apiFetch<DiscoverUser>(`/api/user/${encodeURIComponent(uid)}/public`, { method: "GET" });
}

export async function sendFriendRequest(friendUid: string): Promise<{ ok: true; status: "pending" | "friends" | "rejected"; requestId?: string; idempotent: boolean }> {
  return apiFetch(`/api/friends/requests`, {
    method: "POST",
    body: JSON.stringify({ friendUid }),
  });
}

export async function acceptFriendRequest(requestId: string): Promise<{ ok: true; status: "accepted"; requestId: string }> {
  return apiFetch(`/api/friends/requests/${encodeURIComponent(requestId)}/accept`, { method: "POST", body: "{}" });
}

export async function rejectFriendRequest(requestId: string): Promise<{ ok: true; status: "rejected"; requestId: string }> {
  return apiFetch(`/api/friends/requests/${encodeURIComponent(requestId)}/reject`, { method: "POST", body: "{}" });
}

export async function removeFriend(friendUid: string): Promise<{ ok: true; removedUid: string }> {
  return apiFetch(`/api/friends/${encodeURIComponent(friendUid)}`, { method: "DELETE" });
}

export async function getAdminUsers(): Promise<AdminUser[]> {
  const result = await apiFetch<AdminPage<AdminUser>>("/api/admin/users?limit=20", { method: "GET" });
  return result.items;
}

export async function getAdminUsersPage(limit = 20, cursor?: string, role?: "admin" | "user"): Promise<AdminPage<AdminUser>> {
  const params = new URLSearchParams({ limit: String(limit) });
  if (cursor) params.set("cursor", cursor);
  if (role) params.set("role", role);
  const result = await apiFetch<AdminPage<AdminUser>>(`/api/admin/users?${params}`, { method: "GET" });
  return { items: Array.isArray(result.items) ? result.items : [], nextCursor: typeof result.nextCursor === "string" ? result.nextCursor : null };
}

export async function changeAdminUserRole(uid: string, role: "user" | "admin"): Promise<{ ok: true; uid: string; role: "user" | "admin" }> {
  return apiFetch(`/api/admin/users/${encodeURIComponent(uid)}/role`, {
    method: "PATCH",
    body: JSON.stringify({ role }),
  });
}

export async function getAdminAuditLogs(action?: string): Promise<AdminAuditLog[]> {
  const query = action ? `?action=${encodeURIComponent(action)}` : "";
  const result = await apiFetch<AdminPage<AdminAuditLog>>(`/api/admin/audit-logs${query}`, { method: "GET" });
  return result.items;
}

export async function getAdminAuditLogsPage(limit = 20, cursor?: string, action?: string): Promise<AdminPage<AdminAuditLog>> {
  const params = new URLSearchParams({ limit: String(limit) });
  if (cursor) params.set("cursor", cursor);
  if (action) params.set("action", action);
  const result = await apiFetch<AdminPage<AdminAuditLog>>(`/api/admin/audit-logs?${params}`, { method: "GET" });
  return { items: Array.isArray(result.items) ? result.items : [], nextCursor: typeof result.nextCursor === "string" ? result.nextCursor : null };
}

export async function getAdminMetrics(): Promise<Record<string, number | boolean>> {
  return apiFetch<Record<string, number | boolean>>("/api/admin/metrics", { method: "GET" });
}
