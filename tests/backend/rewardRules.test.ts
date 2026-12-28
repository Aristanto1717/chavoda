import express, { type NextFunction, type Request, type Response } from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  ledger: new Map<string, Record<string, unknown>>(),
  wallets: new Map<string, Record<string, unknown>>(),
  notifications: new Map<string, Record<string, unknown>>()
}));

vi.mock("../../backend/src/services/ledgerService.js", () => ({
  applyLedgerEntry: vi.fn(async (input: Record<string, unknown>) => {
    const key = String(input.idempotencyKey);
    if (state.ledger.has(key)) return { duplicated: true, entry: state.ledger.get(key) };
    const amount = Number(input.amount);
    const uid = String(input.userId);
    state.ledger.set(key, input);
    const wallet = state.wallets.get(uid) ?? { withdrawableReward: 0 };
    state.wallets.set(uid, { ...wallet, withdrawableReward: Number(wallet.withdrawableReward) + amount });
    return input;
  })
}));

vi.mock("../../backend/src/lib/firebaseAdmin.js", () => {
  const db = {
    collection: () => ({
      doc: (uid: string) => ({
        collection: () => ({
          doc: (id = `notice-${Math.random().toString(36).slice(2)}`) => ({
            id,
            set: async (data: Record<string, unknown>, options?: { merge?: boolean }) => {
              const key = `${uid}/${id}`;
              state.notifications.set(key, options?.merge
                ? { ...(state.notifications.get(key) ?? {}), ...data }
                : data);
            }
          }),
          orderBy: () => ({ limit: () => ({ get: async () => ({ docs: [] }) }) }),
          where: (field: string, _operator: string, value: unknown) => ({
            count: () => ({
              get: async () => ({
                data: () => ({ count: [...state.notifications.entries()].filter(([key, data]) => key.startsWith(`${uid}/`) && data[field] === value).length })
              })
            })
          })
        })
      })
    }),
    batch: () => ({ update: () => undefined, commit: async () => undefined })
  };
  return { db, FieldValue: { serverTimestamp: () => "SERVER_TIMESTAMP" } };
});

vi.mock("../../backend/src/middleware/auth.js", () => ({
  requireAuth: (req: Request & { user?: unknown }, res: Response, next: NextFunction) => {
    const token = (req.header("authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
    if (!token) { res.status(401).json({ error: "Missing bearer token" }); return; }
    (req as unknown as { user: { uid: string } }).user = { uid: "user-1" };
    next();
  }
}));

import { awardDailyLogin, awardGiftReceived, awardRoomActivity } from "../../backend/src/services/rewardRulesService.js";
import notificationsRouter, { notifyUser } from "../../backend/src/routes/notifications.js";

beforeEach(() => {
  state.ledger.clear();
  state.wallets.clear();
  state.notifications.clear();
  state.wallets.set("user-1", { withdrawableReward: 0 });
});

describe("reward earning rules", () => {
  it("gift 100 credit awards 10 reward without duplicate replay", async () => {
    await awardGiftReceived({ receiverId: "user-1", giftLedgerId: "gift-001:credit", giftAmount: 100 });
    await awardGiftReceived({ receiverId: "user-1", giftLedgerId: "gift-001:credit", giftAmount: 100 });
    expect(state.wallets.get("user-1")?.withdrawableReward).toBe(10);
  });

  it("10 minute room activity awards 5 once per date bucket", async () => {
    await awardRoomActivity({ roomId: "room-1", uid: "user-1", durationMinutes: 10, livekitVerified: true });
    await awardRoomActivity({ roomId: "room-1", uid: "user-1", durationMinutes: 20, livekitVerified: true });
    expect(state.wallets.get("user-1")?.withdrawableReward).toBe(5);
  });

  it("room activity without LiveKit participation evidence is not rewarded", async () => {
    await awardRoomActivity({ roomId: "room-1", uid: "user-1", durationMinutes: 20, livekitVerified: false });
    expect(state.wallets.get("user-1")?.withdrawableReward).toBe(0);
  });

  it("daily login awards 2 once per day", async () => {
    await awardDailyLogin({ uid: "user-1" });
    await awardDailyLogin({ uid: "user-1" });
    expect(state.wallets.get("user-1")?.withdrawableReward).toBe(2);
  });

  it("sends a notification for a gift", async () => {
    await notifyUser("user-1", { title: "Gift baru diterima", body: "Kamu menerima gift dari Alya", data: { type: "gift" } });
    expect([...state.notifications.values()].some((item) => item.title === "Gift baru diterima")).toBe(true);
  });

  it("notification mark-read route works", async () => {
    const app = express();
    app.use(express.json());
    app.use("/api/notifications", notificationsRouter);
    await notifyUser("user-1", { title: "Tes", body: "Isi" });
    const notificationId = [...state.notifications.keys()][0].split("/")[1];
    const response = await request(app).post(`/api/notifications/${notificationId}/read`).set("Authorization", "Bearer token").send();
    expect(response.status).toBe(200);
  });

  it("reports an accurate unread notification count", async () => {
    const app = express();
    app.use(express.json());
    app.use("/api/notifications", notificationsRouter);
    await notifyUser("user-1", { title: "Belum dibaca", body: "Isi" });
    const readId = await notifyUser("user-1", { title: "Sudah dibaca", body: "Isi" });
    await request(app).post(`/api/notifications/${readId}/read`).set("Authorization", "Bearer token").send();

    const response = await request(app).get("/api/notifications/unread-count").set("Authorization", "Bearer token");
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ count: 1 });
  });
});
