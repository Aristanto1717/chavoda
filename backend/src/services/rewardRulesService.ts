import { applyLedgerEntry } from "./ledgerService.js";

export interface RewardRule {
  id: "gift_received" | "room_activity" | "daily_login";
  title: string;
  description: string;
  reward: number;
}

export const REWARD_RULES: RewardRule[] = [
  { id: "gift_received", title: "Terima gift", description: "Dapatkan 1 reward untuk setiap 10 giftCredit yang diterima.", reward: 1 },
  { id: "room_activity", title: "Aktif di voice room", description: "Dapatkan 5 reward setelah aktif 10 menit dalam satu bucket jam.", reward: 5 },
  { id: "daily_login", title: "Login harian", description: "Dapatkan 2 reward saat login pertama setiap hari.", reward: 2 }
];

export async function awardGiftReceived(input: {
  receiverId: string;
  giftLedgerId: string;
  giftAmount: number;
}) {
  if (!Number.isSafeInteger(input.giftAmount) || input.giftAmount <= 0) return null;
  const amount = Math.floor(input.giftAmount / 10);
  if (amount <= 0) return null;

  return applyLedgerEntry({
    userId: input.receiverId,
    type: "reward",
    direction: "credit",
    amount,
    idempotencyKey: `gift-reward:${input.giftLedgerId}`,
    metadata: { rule: "gift_received", giftLedgerId: input.giftLedgerId, giftAmount: input.giftAmount }
  });
}

export async function awardRoomActivity(input: {
  roomId: string;
  uid: string;
  durationMinutes: number;
  livekitVerified: boolean;
}) {
  if (!input.livekitVerified) return null;
  if (!Number.isSafeInteger(input.durationMinutes) || input.durationMinutes < 0 || input.durationMinutes > 240) {
    throw Object.assign(new Error("durationMinutes must be an integer from 0 to 240."), { status: 400 });
  }
  if (input.durationMinutes < 10) return null;

  const dateBucket = new Date().toISOString().slice(0, 13);
  return applyLedgerEntry({
    userId: input.uid,
    type: "reward",
    direction: "credit",
    amount: 5,
    idempotencyKey: `room-reward:${input.roomId}:${input.uid}:${dateBucket}`,
    metadata: { rule: "room_activity", roomId: input.roomId, durationMinutes: input.durationMinutes, dateBucket }
  });
}

export async function awardDailyLogin(input: { uid: string }) {
  const date = new Date().toISOString().slice(0, 10);
  return applyLedgerEntry({
    userId: input.uid,
    type: "reward",
    direction: "credit",
    amount: 2,
    idempotencyKey: `daily-login:${input.uid}:${date}`,
    metadata: { rule: "daily_login", date }
  });
}
