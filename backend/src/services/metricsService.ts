import type { NextFunction, Request, Response } from "express";
import { db } from "../lib/firebaseAdmin.js";

interface MetricsState {
  startedAt: number;
  requestTotal: number;
  errors5xx: number;
  rateLimited429: number;
}

const state: MetricsState = {
  startedAt: Date.now(),
  requestTotal: 0,
  errors5xx: 0,
  rateLimited429: 0
};

export function metricsMiddleware(req: Request, res: Response, next: NextFunction): void {
  const started = process.hrtime.bigint();
  state.requestTotal += 1;

  res.on("finish", () => {
    const durationMs = Number(process.hrtime.bigint() - started) / 1_000_000;
    if (res.statusCode >= 500) state.errors5xx += 1;
    if (res.statusCode === 429) state.rateLimited429 += 1;

    const uid = (req as Request & { user?: { uid?: string } }).user?.uid;
    const requestId = (req as Request & { requestId?: string }).requestId;
    console.info(JSON.stringify({
      requestId: requestId ?? null,
      method: req.method,
      path: req.originalUrl.split("?")[0],
      status: res.statusCode,
      durationMs: Math.round(durationMs * 100) / 100,
      uid: uid ?? null
    }));
  });

  next();
}

function startOfUtcToday(now = new Date()): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

async function countLedgerCreatedToday(): Promise<number> {
  const snapshot = await db.collection("ledger")
    .where("createdAt", ">=", startOfUtcToday())
    .get();
  return snapshot.size;
}

async function countGiftCreatedToday(): Promise<number> {
  const snapshot = await db.collection("gift_transactions")
    .where("createdAt", ">=", startOfUtcToday())
    .get();
  return snapshot.size;
}

async function countActiveUsersApprox(): Promise<number> {
  const snapshot = await db.collection("users")
    .where("lastActiveAt", ">=", new Date(Date.now() - 24 * 60 * 60 * 1000))
    .get();
  return snapshot.size;
}

async function countWaitingMatches(): Promise<number> {
  const snapshot = await db.collection("match_queue")
    .where("status", "==", "waiting")
    .get();
  return snapshot.size;
}

async function countChatMessagesToday(): Promise<number> {
  const snapshot = await db.collectionGroup("messages")
    .where("createdAt", ">=", startOfUtcToday())
    .get();
  return snapshot.size;
}

async function countPendingWithdrawals(): Promise<number> {
  const snapshot = await db.collection("withdrawal_requests")
    .where("status", "==", "pending")
    .get();
  return snapshot.size;
}

export async function getMetricsSummary() {
  const [ledgerToday, giftToday, withdrawalPending, activeUsersApprox, matchWaiting, chatMessagesToday] = await Promise.all([
    countLedgerCreatedToday(),
    countGiftCreatedToday(),
    countPendingWithdrawals(),
    countActiveUsersApprox(),
    countWaitingMatches(),
    countChatMessagesToday()
  ]);

  return {
    uptime: Math.max(0, Math.floor((Date.now() - state.startedAt) / 1000)),
    requestTotal: state.requestTotal,
    errors5xx: state.errors5xx,
    rateLimited429: state.rateLimited429,
    ledgerToday,
    giftToday,
    withdrawalPending,
    activeUsersApprox,
    matchWaiting,
    chatMessagesToday
  };
}
