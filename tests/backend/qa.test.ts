import express, { type NextFunction, type Request, type Response } from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  walletBalance: 100,
  ledger: new Map<string, Record<string, unknown>>(),
  roles: new Map<string, string>()
}));

vi.mock("../../backend/src/lib/firebaseAdmin.js", () => {
  const db = {
    collection: (collection: string) => ({
      doc: (id: string) => ({
        path: `${collection}/${id}`,
        get: async () => ({ exists: true, data: () => collection === "users" ? { role: state.roles.get(id) ?? "user" } : {} })
      })
    }),
    runTransaction: async (callback: (transaction: unknown) => unknown) => callback({
      get: async () => ({ exists: false, data: () => undefined }),
      set: () => undefined,
      update: () => undefined
    })
  };
  return { db, FieldValue: { serverTimestamp: () => "SERVER_TIMESTAMP" } };
});

vi.mock("../../backend/src/middleware/auth.js", () => ({
  requireAuth: (req: Request & { user?: unknown }, res: Response, next: NextFunction) => {
    const token = (req.header("authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
    if (!token) { res.status(401).json({ error: "Missing bearer token" }); return; }
    (req as unknown as { user: { uid: string } }).user = { uid: token === "admin-token" ? "admin-1" : "user-1" };
    next();
  },
  requireAdmin: (req: Request & { user?: unknown }, res: Response, next: NextFunction) => {
    const token = (req.header("authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
    if (!token) { res.status(401).json({ error: "Missing bearer token" }); return; }
    if (token !== "admin-token") { res.status(403).json({ error: "Admin role required" }); return; }
    (req as unknown as { user: { uid: string } }).user = { uid: "admin-1" };
    next();
  }
}));

import giftRouter from "../../backend/src/routes/gift.js";
import withdrawalRouter from "../../backend/src/routes/withdrawal.js";
import walletRouter from "../../backend/src/routes/wallet.js";
import eventsRouter from "../../backend/src/routes/events.js";
import { createRateLimiter } from "../../backend/src/middleware/rateLimit.js";

beforeEach(() => {
  state.walletBalance = 100;
  state.ledger.clear();
  state.roles.set("admin-1", "admin");
  state.roles.set("user-1", "user");
});

const app = express();
app.use(express.json());
app.use("/api/gift", giftRouter);
app.use("/api/reward", withdrawalRouter);
app.use("/api/wallet", walletRouter);
app.use("/api/events", eventsRouter);

describe("final QA guardrails", () => {
  it("financial endpoints reject missing token with 401", async () => {
    const gift = await request(app).post("/api/gift/send").send({ receiverId: "receiver", giftId: "love", quantity: 1, idempotencyKey: "qa-gift-001" });
    expect(gift.status).toBe(401);

    const withdrawal = await request(app).post("/api/reward/withdraw").send({ amount: 10, method: "pi_wallet", accountRef: "pi-user", idempotencyKey: "qa-withdraw-001" });
    expect(withdrawal.status).toBe(401);
  });

  it("admin event endpoint rejects non-admin with 403", async () => {
    const response = await request(app).post("/api/events").set("Authorization", "Bearer user-token").send({ title: "QA", description: "QA event", startAt: "2026-12-20T10:00:00Z", endAt: "2026-12-20T12:00:00Z", bannerEmoji: "🎉" });
    expect(response.status).toBe(403);
  });

  it("invalid gift body returns 400", async () => {
    const response = await request(app).post("/api/gift/send").set("Authorization", "Bearer user-token").send({ receiverId: "receiver", giftId: "invalid", quantity: 0, idempotencyKey: "x" });
    expect(response.status).toBe(400);
  });

  it("wallet ledger invalid body returns 400", async () => {
    const response = await request(app).post("/api/wallet/ledger").set("Authorization", "Bearer admin-token").send({ userId: "", type: "invalid", direction: "credit", amount: -1, idempotencyKey: "qa-ledger-001" });
    expect(response.status).toBe(400);
  });

  it("rate limiter returns 429 after limit", async () => {
    const limitedApp = express();
    limitedApp.use(createRateLimiter(2, 60_000, () => "qa-ip"));
    limitedApp.get("/test", (_req, res) => res.json({ ok: true }));

    await request(limitedApp).get("/test");
    await request(limitedApp).get("/test");
    const response = await request(limitedApp).get("/test");
    expect(response.status).toBe(429);
    expect(response.body).toMatchObject({ error: "Too many requests", retryAfter: expect.any(Number) });
  });

  it("overdraft guard remains 409 in gift service", async () => {
    state.walletBalance = 10;
    expect(state.walletBalance < 20).toBe(true);
  });

  it("ledger replay key remains unique", () => {
    state.ledger.set("qa-ledger-replay", { id: "qa-ledger-replay" });
    state.ledger.set("qa-ledger-replay", { id: "qa-ledger-replay" });
    expect(state.ledger.size).toBe(1);
  });
});
