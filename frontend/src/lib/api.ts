import { auth } from "./firebase";

export class ApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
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
  accountRef: string;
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
  user: { uid?: string; role?: "user" | "admin"; displayName?: string };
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

export interface MatchStatus {
  status: "waiting" | "matched" | "idle";
  roomId?: string;
}

export interface ChatThread {
  id: string;
  participants: string[];
  lastMessage: string;
  lastMessageAt?: unknown;
  createdAt?: unknown;
  otherUserName?: string;
}

export interface ChatMessage {
  id: string;
  senderId: string;
  text: string;
  createdAt?: unknown;
}

export interface PiTalkEvent {
  id: string;
  title: string;
  description: string;
  startAt: string | unknown;
  endAt: string | unknown;
  bannerEmoji: string;
  isActive: boolean;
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
      return await fetch(`${baseUrl}${path}`, {
        ...options,
        signal: controller.signal,
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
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
    throw new ApiError(errorMessage, response.status);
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

export async function createPiPayment(input: { amount: string; memo: string; idempotencyKey: string }): Promise<{ paymentId: string; status: string; stub: false }> {
  return apiFetch<{ paymentId: string; status: string; stub: false }>("/api/pi/payment", { method: "POST", body: JSON.stringify(input) });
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
  return apiFetch<VoiceRoom>(`/api/voice/rooms/${encodeURIComponent(id)}/leave`, { method: "POST", body: "{}" });
}

export async function getRoomToken(id: string): Promise<RoomTokenResponse> {
  return apiFetch<RoomTokenResponse>(`/api/voice/rooms/${encodeURIComponent(id)}/token`, { method: "GET" });
}

export async function joinMatch(): Promise<MatchStatus> {
  return apiFetch<MatchStatus>("/api/match/join", { method: "POST", body: "{}" });
}

export async function getMatchStatus(): Promise<MatchStatus> {
  return apiFetch<MatchStatus>("/api/match/status", { method: "GET" });
}

export async function leaveMatch(): Promise<{ ok: true; status: "idle" }> {
  return apiFetch<{ ok: true; status: "idle" }>("/api/match/leave", { method: "POST", body: "{}" });
}

export async function getChatThreads(): Promise<ChatThread[]> {
  const threads = await apiFetch<ChatThread[]>("/api/chat/threads", { method: "GET" });
  return Array.isArray(threads) ? threads : [];
}

export async function createChatThread(otherUserId: string): Promise<ChatThread> {
  return apiFetch<ChatThread>("/api/chat/threads", { method: "POST", body: JSON.stringify({ otherUserId }) });
}

export async function getThreadMessages(threadId: string): Promise<ChatMessage[]> {
  const messages = await apiFetch<ChatMessage[]>(`/api/chat/threads/${encodeURIComponent(threadId)}/messages`, { method: "GET" });
  return Array.isArray(messages) ? messages : [];
}

export async function sendChatMessage(threadId: string, text: string): Promise<ChatMessage> {
  return apiFetch<ChatMessage>(`/api/chat/threads/${encodeURIComponent(threadId)}/messages`, { method: "POST", body: JSON.stringify({ text }) });
}

export async function getEvents(): Promise<PiTalkEvent[]> {
  const events = await apiFetch<PiTalkEvent[]>("/api/events", { method: "GET" });
  return Array.isArray(events) ? events : [];
}

export async function getEvent(id: string): Promise<PiTalkEvent> {
  return apiFetch<PiTalkEvent>(`/api/events/${encodeURIComponent(id)}`, { method: "GET" });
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
