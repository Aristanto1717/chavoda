import express, { type NextFunction, type Request, type Response } from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  wallets: new Map<string, Record<string, unknown>>(),
  users: new Map<string, Record<string, unknown>>(),
  ledger: new Map<string, Record<string, unknown>>(),
  requests: new Map<string, Record<string, unknown>>()
}));

vi.mock("../../backend/src/lib/firebaseAdmin.js", () => {
  const doc = (collection: string, id: string) => ({ path: `${collection}/${id}` });
  const collectionMap = (collection: string): Map<string, Record<string, unknown>> => {
    if (collection === "users") return state.users;
    if (collection === "wallets") return state.wallets;
    if (collection === "ledger") return state.ledger;
    return state.requests;
  };

  const db = {
    collection: (collection: string) => {
      const query = { filters: [] as Array<[string, string, unknown]> };
      const collectionRef = {
        doc: (id?: string) => {
          const resolvedId = id ?? `auto-${Math.random().toString(36).slice(2)}`;
          const reference = doc(collection, resolvedId);
          return {
            ...reference,
            get: async () => {
              const value = collectionMap(collection).get(resolvedId);
              return { exists: Boolean(value), id: resolvedId, data: () => value };
            },
            set: async (data: Record<string, unknown>) => { collectionMap(collection).set(resolvedId, data); }
          };
        },
        where: (field: string, operator: string, value: unknown) => {
          query.filters.push([field, operator, value]);
          return collectionRef;
        },
        orderBy: () => collectionRef,
        limit: () => collectionRef,
        get: async () => ({
          docs: [...collectionMap(collection)].filter(([, data]) =>
            query.filters.every(([field, operator, value]) => operator === "==" && data[field] === value)
          ).map(([id, data]) => ({ id, data: () => data }))
        })
      };
      return collectionRef;
    },
    runTransaction: async (callback: (transaction: unknown) => unknown) => {
      const writes: Array<{ operation: "set" | "update"; path: string; data: Record<string, unknown> }> = [];
      const transaction = {
        get: async (reference: { path: string }) => {
          const [collection, id] = reference.path.split("/");
          const value = collectionMap(collection).get(id);
          return { exists: Boolean(value), data: () => value };
        },
        set: (reference: { path: string }, data: Record<string, unknown>) => writes.push({ operation: "set", path: reference.path, data }),
        update: (reference: { path: string }, data: Record<string, unknown>) => writes.push({ operation: "update", path: reference.path, data })
      };
      const result = await callback(transaction);
      for (const write of writes) {
        const [collection, id] = write.path.split("/");
        const target = collectionMap(collection);
        target.set(id, write.operation === "set" ? write.data : { ...(target.get(id) ?? {}), ...write.data });
      }
      return result;
    }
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
    const uid = token === "admin-token" ? "admin-1" : "user-1";
    (req as unknown as { user: { uid: string } }).user = { uid };
    if (uid !== "admin-1") { res.status(403).json({ error: "Admin role required" }); return; }
    next();
  }
}));

import withdrawalRouter from "../../backend/src/routes/withdrawal.js";

const app = express();
app.use(express.json());
app.use("/api/reward", withdrawalRouter);

function withdrawalRequest(overrides: Record<string, unknown> = {}) {
  return {
    amount: 30,
    method: "pi_wallet",
    accountRef: "pi-account-1",
    idempotencyKey: "withdraw-test-001",
    ...overrides
  };
}

beforeEach(() => {
  process.env.WITHDRAWAL_ENCRYPTION_KEY = "11".repeat(32);
  process.env.WITHDRAWAL_HASH_SALT = "withdrawal-test-salt-with-at-least-32-bytes";
  state.wallets.clear();
  state.users.clear();
  state.ledger.clear();
  state.requests.clear();
  state.users.set("user-1", { role: "user" });
  state.users.set("admin-1", { role: "admin" });
  state.wallets.set("user-1", { userId: "user-1", withdrawableReward: 100 });
});

describe("reward withdrawal", () => {
  it("rejects amount above reward balance with 409", async () => {
    const response = await request(app).post("/api/reward/withdraw").set("Authorization", "Bearer user-token").send(withdrawalRequest({ amount: 101 }));
    expect(response.status).toBe(409);
  });

  it("creates pending hold and debit ledger entry", async () => {
    const response = await request(app).post("/api/reward/withdraw").set("Authorization", "Bearer user-token").send(withdrawalRequest());
    expect(response.status).toBe(200);
    expect(state.wallets.get("user-1")?.withdrawableReward).toBe(70);
    expect(state.ledger.get("withdraw-test-001")?.direction).toBe("debit");
    const storedRequest = [...state.requests.values()].find((item) => item.status === "pending");
    expect(storedRequest).toBeDefined();
    expect(storedRequest).not.toHaveProperty("accountRef");
    expect(storedRequest).toMatchObject({
      accountRefMasked: "pi-a****nt-1",
      accountRefCiphertext: expect.any(String),
      accountRefIv: expect.any(String),
      accountRefTag: expect.any(String)
    });
    expect(JSON.stringify(storedRequest)).not.toContain("pi-account-1");
  });

  it("returns only masked account references from user and admin withdrawal endpoints", async () => {
    await request(app).post("/api/reward/withdraw").set("Authorization", "Bearer user-token").send(withdrawalRequest());

    const userResponse = await request(app)
      .get("/api/reward/withdrawals/me")
      .set("Authorization", "Bearer user-token");
    const adminResponse = await request(app)
      .get("/api/reward/withdrawals")
      .set("Authorization", "Bearer admin-token");

    for (const response of [userResponse, adminResponse]) {
      expect(response.status).toBe(200);
      expect(JSON.stringify(response.body)).not.toContain("pi-account-1");
      expect(JSON.stringify(response.body)).not.toContain("accountRefCiphertext");
      expect(response.body[0]).toMatchObject({ accountRefMasked: "pi-a****nt-1" });
      expect(response.body[0]).not.toHaveProperty("accountRef");
    }
  });

  it("replays the same idempotency key without double hold", async () => {
    const body = withdrawalRequest();
    const first = await request(app).post("/api/reward/withdraw").set("Authorization", "Bearer user-token").send(body);
    const replay = await request(app).post("/api/reward/withdraw").set("Authorization", "Bearer user-token").send(body);
    expect(first.status).toBe(200);
    expect(replay.status).toBe(200);
    expect(replay.body.requestId).toBe(first.body.requestId);
    expect(state.wallets.get("user-1")?.withdrawableReward).toBe(70);
  });

  it("rejects reusing an idempotency key for a different withdrawal payload", async () => {
    const body = withdrawalRequest();
    const first = await request(app).post("/api/reward/withdraw").set("Authorization", "Bearer user-token").send(body);
    const collision = await request(app).post("/api/reward/withdraw").set("Authorization", "Bearer user-token").send(withdrawalRequest({ amount: 31 }));

    expect(first.status).toBe(200);
    expect(collision.status).toBe(409);
    expect(state.wallets.get("user-1")?.withdrawableReward).toBe(70);
  });

  it("rejects reusing an idempotency key with a different account reference", async () => {
    await request(app).post("/api/reward/withdraw").set("Authorization", "Bearer user-token").send(withdrawalRequest());
    const collision = await request(app).post("/api/reward/withdraw").set("Authorization", "Bearer user-token").send(withdrawalRequest({ accountRef: "pi-account-2" }));

    expect(collision.status).toBe(409);
    expect(state.wallets.get("user-1")?.withdrawableReward).toBe(70);
  });

  it("rejects approval by non-admin with 403", async () => {
    const response = await request(app).post("/api/reward/withdrawals/req-1/approve").set("Authorization", "Bearer user-token").send();
    expect(response.status).toBe(403);
  });

  it("approves a pending request by admin", async () => {
    await request(app).post("/api/reward/withdraw").set("Authorization", "Bearer user-token").send(withdrawalRequest());
    const requestId = [...state.requests.keys()][0];
    const response = await request(app).post(`/api/reward/withdrawals/${requestId}/approve`).set("Authorization", "Bearer admin-token").send();
    expect(response.status).toBe(200);
    expect(state.requests.get(requestId)?.status).toBe("approved");
  });

  it("rejects by admin and refunds reward with refund ledger", async () => {
    await request(app).post("/api/reward/withdraw").set("Authorization", "Bearer user-token").send(withdrawalRequest());
    const requestId = [...state.requests.keys()][0];
    const response = await request(app).post(`/api/reward/withdrawals/${requestId}/reject`).set("Authorization", "Bearer admin-token").send({ reason: "Account verification failed" });
    expect(response.status).toBe(200);
    expect(state.wallets.get("user-1")?.withdrawableReward).toBe(100);
    expect(state.requests.get(requestId)?.status).toBe("rejected");
    expect(state.ledger.get(`refund:${requestId}`)?.direction).toBe("credit");
  });

  it("rejects refunding an already approved request with 409", async () => {
    await request(app).post("/api/reward/withdraw").set("Authorization", "Bearer user-token").send(withdrawalRequest());
    const requestId = [...state.requests.keys()][0];
    await request(app).post(`/api/reward/withdrawals/${requestId}/approve`).set("Authorization", "Bearer admin-token").send();
    const response = await request(app).post(`/api/reward/withdrawals/${requestId}/reject`).set("Authorization", "Bearer admin-token").send();
    expect(response.status).toBe(409);
  });
});
