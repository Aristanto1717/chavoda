import express, { type NextFunction, type Request, type Response } from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  wallets: new Map<string, Record<string, unknown>>(),
  users: new Map<string, Record<string, unknown>>(),
  ledger: new Map<string, Record<string, unknown>>(),
  giftTransactions: new Map<string, Record<string, unknown>>(),
  failNextRewardWrite: false
}));

vi.mock("../../backend/src/lib/firebaseAdmin.js", () => {
  const doc = (collection: string, id: string) => ({ path: `${collection}/${id}` });
  const collectionMap = (collection: string): Map<string, Record<string, unknown>> => {
    if (collection === "users") return state.users;
    if (collection === "wallets") return state.wallets;
    if (collection === "ledger") return state.ledger;
    return state.giftTransactions;
  };

  const db = {
    collection: (collection: string) => ({ doc: (id: string) => doc(collection, id) }),
    runTransaction: async (callback: (transaction: unknown) => unknown) => {
      const writes: Array<{ operation: "set" | "update"; path: string; data: Record<string, unknown> }> = [];
      const transaction = {
        get: async (reference: { path: string }) => {
          const [collection, id] = reference.path.split("/");
          const value = collectionMap(collection).get(id);
          return { exists: Boolean(value), data: () => value };
        },
        set: (reference: { path: string }, data: Record<string, unknown>) => {
          if (state.failNextRewardWrite && reference.path.includes(":credit") && reference.path.includes("gift-reward:")) {
            state.failNextRewardWrite = false;
            throw new Error("Simulated reward ledger write failure");
          }
          writes.push({ operation: "set", path: reference.path, data });
        },
        update: (reference: { path: string }, data: Record<string, unknown>) => {
          writes.push({ operation: "update", path: reference.path, data });
        }
      };

      const result = await callback(transaction);
      for (const write of writes) {
        const [collection, id] = write.path.split("/");
        const target = collectionMap(collection);
        if (write.operation === "set") {
          target.set(id, write.data);
        } else {
          target.set(id, { ...(target.get(id) ?? {}), ...write.data });
        }
      }
      return result;
    }
  };

  return {
    db,
    FieldValue: { serverTimestamp: () => "SERVER_TIMESTAMP" }
  };
});

vi.mock("../../backend/src/middleware/auth.js", () => ({
  requireAuth: (req: Request & { user?: unknown }, res: Response, next: NextFunction) => {
    const authorization = req.header("authorization") ?? "";
    const token = authorization.match(/^Bearer\s+(.+)$/i)?.[1]?.trim();
    if (!token) {
      res.status(401).json({ error: "Missing bearer token" });
      return;
    }
    req.user = { uid: token === "receiver-token" ? "receiver-1" : "sender-1" };
    next();
  }
}));

import giftRouter from "../../backend/src/routes/gift.js";

const app = express();
app.use(express.json());
app.use("/api/gift", giftRouter);

function giftRequest(overrides: Record<string, unknown> = {}) {
  return {
    receiverId: "receiver-1",
    giftId: "love",
    quantity: 1,
    message: "Terima kasih!",
    idempotencyKey: "gift-test-001",
    ...overrides
  };
}

beforeEach(() => {
  state.wallets.clear();
  state.users.clear();
  state.ledger.clear();
  state.giftTransactions.clear();
  state.users.set("sender-1", { displayName: "Sender" });
  state.users.set("receiver-1", { displayName: "Receiver" });
  state.wallets.set("sender-1", { userId: "sender-1", giftCredit: 100 });
  state.wallets.set("receiver-1", { userId: "receiver-1", giftCredit: 5, withdrawableReward: 0 });
  state.failNextRewardWrite = false;
});

describe("POST /api/gift/send", () => {
  it("returns catalog data from the backend source of truth", async () => {
    const response = await request(app).get("/api/gift/catalog").set("Authorization", "Bearer sender-token");
    expect(response.status).toBe(200);
    expect(response.body).toContainEqual({ id: "love", name: "Love", priceCredit: 20 });
    expect(response.body).toHaveLength(6);
  });

  it("rejects sending a gift to self with 403", async () => {
    const response = await request(app)
      .post("/api/gift/send")
      .set("Authorization", "Bearer sender-token")
      .send(giftRequest({ receiverId: "sender-1" }));

    expect(response.status).toBe(403);
    expect(state.wallets.get("sender-1")?.giftCredit).toBe(100);
  });

  it("returns 409 when sender balance is insufficient", async () => {
    state.wallets.set("sender-1", { userId: "sender-1", giftCredit: 10 });
    const response = await request(app)
      .post("/api/gift/send")
      .set("Authorization", "Bearer sender-token")
      .send(giftRequest());

    expect(response.status).toBe(409);
    expect(state.wallets.get("sender-1")?.giftCredit).toBe(10);
    expect(state.wallets.get("receiver-1")?.giftCredit).toBe(5);
    expect(state.ledger.size).toBe(0);
  });

  it("debits and credits wallets and writes paired ledger entries", async () => {
    const response = await request(app)
      .post("/api/gift/send")
      .set("Authorization", "Bearer sender-token")
      .send(giftRequest());

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      ok: true,
      giftId: "love",
      quantity: 1,
      total: 20,
      senderBalance: 80,
      receiverId: "receiver-1",
      idempotencyKey: "gift-test-001"
    });
    expect(state.wallets.get("sender-1")?.giftCredit).toBe(80);
    expect(state.wallets.get("receiver-1")?.giftCredit).toBe(25);
    expect(state.wallets.get("receiver-1")?.withdrawableReward).toBe(2);
    expect(state.ledger.size).toBe(3);
    expect(state.ledger.get("gift-test-001:debit")?.direction).toBe("debit");
    expect(state.ledger.get("gift-test-001:credit")?.direction).toBe("credit");
    expect(state.ledger.get("gift-reward:gift-test-001:credit")?.direction).toBe("credit");
    expect(state.giftTransactions.has("gift-test-001")).toBe(true);
  });

  it("rolls back the gift and reward atomically when reward ledger write fails", async () => {
    state.failNextRewardWrite = true;
    const failed = await request(app)
      .post("/api/gift/send")
      .set("Authorization", "Bearer sender-token")
      .send(giftRequest({ idempotencyKey: "gift-rollback-001" }));

    expect(failed.status).toBe(500);
    expect(state.wallets.get("sender-1")?.giftCredit).toBe(100);
    expect(state.wallets.get("receiver-1")?.giftCredit).toBe(5);
    expect(state.wallets.get("receiver-1")?.withdrawableReward).toBe(0);
    expect(state.giftTransactions.has("gift-rollback-001")).toBe(false);
    expect(state.ledger.has("gift-rollback-001:credit")).toBe(false);

    const retry = await request(app)
      .post("/api/gift/send")
      .set("Authorization", "Bearer sender-token")
      .send(giftRequest({ idempotencyKey: "gift-rollback-001" }));

    expect(retry.status).toBe(200);
    expect(state.wallets.get("sender-1")?.giftCredit).toBe(80);
    expect(state.wallets.get("receiver-1")?.giftCredit).toBe(25);
    expect(state.wallets.get("receiver-1")?.withdrawableReward).toBe(2);
  });

  it("rejects an invalid giftId with 400", async () => {
    const response = await request(app)
      .post("/api/gift/send")
      .set("Authorization", "Bearer sender-token")
      .send(giftRequest({ giftId: "invalid-gift" }));

    expect(response.status).toBe(400);
  });

  it("replays the same idempotency key without applying balances twice", async () => {
    const body = giftRequest();
    const first = await request(app)
      .post("/api/gift/send")
      .set("Authorization", "Bearer sender-token")
      .send(body);
    const replay = await request(app)
      .post("/api/gift/send")
      .set("Authorization", "Bearer sender-token")
      .send(body);

    expect(first.status).toBe(200);
    expect(replay.status).toBe(200);
    expect(replay.body).toEqual(first.body);
    expect(state.wallets.get("sender-1")?.giftCredit).toBe(80);
    expect(state.wallets.get("receiver-1")?.giftCredit).toBe(25);
    expect(state.ledger.size).toBe(3);
  });

  it("rejects reusing an idempotency key for a different gift payload", async () => {
    const body = giftRequest();
    const first = await request(app)
      .post("/api/gift/send")
      .set("Authorization", "Bearer sender-token")
      .send(body);
    const collision = await request(app)
      .post("/api/gift/send")
      .set("Authorization", "Bearer sender-token")
      .send(giftRequest({ quantity: 2 }));

    expect(first.status).toBe(200);
    expect(collision.status).toBe(409);
    expect(state.wallets.get("sender-1")?.giftCredit).toBe(80);
    expect(state.wallets.get("receiver-1")?.giftCredit).toBe(25);
  });

  it("rejects an idempotency key owned by a different sender", async () => {
    await request(app)
      .post("/api/gift/send")
      .set("Authorization", "Bearer sender-token")
      .send(giftRequest());
    const collision = await request(app)
      .post("/api/gift/send")
      .set("Authorization", "Bearer receiver-token")
      .send(giftRequest({ receiverId: "sender-1" }));

    expect(collision.status).toBe(409);
  });
});
