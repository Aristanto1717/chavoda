import { db } from "../lib/firebaseAdmin.js";

export type LeaderboardPeriod = "weekly" | "monthly" | "yearly";

export interface LeaderboardEntry {
  rank: number;
  uid: string;
  displayName: string;
  photoURL: string;
  score: number;
}

interface Aggregate {
  score: number;
  lastCreatedAtMs: number;
}

type RankedAggregate = [string, Aggregate];

const CACHE_TTL_MS = 60_000;
const cache = new Map<string, { expiresAt: number; entries: LeaderboardEntry[] }>();

export function leaderboardStartDate(period: LeaderboardPeriod, now = new Date()): Date {
  if (period === "weekly") return new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
  if (period === "monthly") return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  return new Date(Date.UTC(now.getUTCFullYear(), 0, 1));
}

function sortAggregates(aggregates: Map<string, Aggregate>): RankedAggregate[] {
  return [...aggregates.entries()].sort((left, right) => {
    if (right[1].score !== left[1].score) return right[1].score - left[1].score;
    return left[1].lastCreatedAtMs - right[1].lastCreatedAtMs;
  });
}

async function getRewardAggregates(period: LeaderboardPeriod): Promise<RankedAggregate[]> {
  const startDate = leaderboardStartDate(period);
  const snapshot = await db.collection("ledger")
    .where("type", "==", "reward")
    .where("direction", "==", "credit")
    .where("createdAt", ">=", startDate)
    .get();

  const aggregates = new Map<string, Aggregate>();
  snapshot.docs.forEach((document) => {
    const data = document.data();
    const uid = typeof data.userId === "string" ? data.userId : "";
    const amount = typeof data.amount === "number" && Number.isSafeInteger(data.amount) && data.amount > 0
      ? data.amount
      : 0;
    if (!uid || amount <= 0) return;

    const ledgerTime = createdAtMs(data.createdAt);
    const existing = aggregates.get(uid);
    aggregates.set(uid, {
      score: (existing?.score ?? 0) + amount,
      lastCreatedAtMs: Math.max(existing?.lastCreatedAtMs ?? 0, ledgerTime)
    });
  });

  return sortAggregates(aggregates);
}

function createdAtMs(value: unknown): number {
  if (value instanceof Date) return value.getTime();
  if (typeof value === "string") {
    const parsed = Date.parse(value);
    return Number.isNaN(parsed) ? 0 : parsed;
  }
  if (typeof value === "object" && value !== null && "toDate" in value) {
    const converter = (value as { toDate?: () => Date }).toDate;
    if (typeof converter === "function") {
      const date = converter.call(value);
      if (!Number.isNaN(date.getTime())) return date.getTime();
    }
  }
  return 0;
}

export async function getLeaderboard(input: {
  period: LeaderboardPeriod;
  limit?: number;
}): Promise<LeaderboardEntry[]> {
  const limit = input.limit ?? 20;
  const cacheKey = `${input.period}:${limit}`;
  const cached = cache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) return cached.entries;

  const sorted = (await getRewardAggregates(input.period)).slice(0, limit);

  const refs = sorted.map(([uid]) => db.collection("users").doc(uid));
  const profiles = refs.length > 0 ? await db.getAll(...refs) : [];
  const profileByUid = new Map<string, FirebaseFirestore.DocumentData>();
  profiles.forEach((profile) => {
    if (profile.exists) profileByUid.set(profile.id, profile.data() as FirebaseFirestore.DocumentData);
  });

  const entries: LeaderboardEntry[] = sorted.map(([uid, aggregate], index) => {
    const profile = profileByUid.get(uid);
    return {
      rank: index + 1,
      uid,
      displayName: typeof profile?.displayName === "string" && profile.displayName.trim()
        ? profile.displayName.trim()
        : "Chavoda User",
      photoURL: typeof profile?.photoURL === "string" ? profile.photoURL : "",
      score: aggregate.score
    };
  });

  cache.set(cacheKey, { expiresAt: Date.now() + CACHE_TTL_MS, entries });
  return entries;
}

export async function getMyLeaderboardRank(input: {
  period: LeaderboardPeriod;
  uid: string;
}): Promise<(LeaderboardEntry & { uid: string }) | null> {
  const sorted = await getRewardAggregates(input.period);
  const position = sorted.findIndex(([uid]) => uid === input.uid);
  if (position < 0) return null;

  const profile = await db.collection("users").doc(input.uid).get();
  const data = profile.exists ? profile.data() as FirebaseFirestore.DocumentData : null;
  return {
    rank: position + 1,
    uid: input.uid,
    displayName: typeof data?.displayName === "string" && data.displayName.trim()
      ? data.displayName.trim()
      : "Chavoda User",
    photoURL: typeof data?.photoURL === "string" ? data.photoURL : "",
    score: sorted[position][1].score
  };
}
