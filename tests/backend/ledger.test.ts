import express from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  wallets: new Map<string, Record<string, unknown>>(),
  ledger: new Map<string, Record<string, unknown>>(),
  rewardAccounts: new Map<string, Record<string, unknown>>(),
  users: new Map<string, Record<string, unknown>>()
}));

vi.mock("../../backend/src/lib/firebaseAdmin.js", () => {
  const doc = (path: string, id: string) => ({ path: `${path}/${id}` });
  const db = {
    collection: (collectionName: string) => ({
      doc: (id: string) => {
        const ref = doc(collectionName, id);
        return {
          ...ref,
          get: async () => {
            let data: Record<string, unknown> | undefined;
            if (collectionName === "users") data = state.users.get(id);
            if (collectionName === "wallets") data = state.wallets.get(id);
            if (collectionName === "reward_accounts") data = state.rewardAccounts.get(id);
            return { exists: Boolean(data), data: () => data };
          }
        };
      }
    }),
    runTransaction: async (callback: (transaction: unknown) => unknown) => {
      const transaction = {
        get: async (ref: { path: string }) => {
          const [, id] = ref.path.split("/");
          if (ref.path.startsWith("ledger/")) {
            const data = state.ledger.get(id);
            return { exists: Boolean(data), data: () => data };
          }
          if (ref.path.startsWith("wallets/")) {
            const data = state.wallets.get(id);
            return { exists: Boolean(data), data: () => data };
          }
          if (ref.path.startsWith("reward_accounts/")) {
            const data = state.rewardAccounts.get(id);
            return { exists: Boolean(data), data: () => data };
          }
          if (ref.path.startsWith("users/")) {
            const data = state.users.get(id);
            return { exists: Boolean(data), data: () => data };
          }
          return { exists: false, data: () => undefined };
        },
        update: (ref: { path: string }, data: Record<string, unknown>) => {
          const [, id] = ref.path.split("/");
          if (ref.path.startsWith("wallets/")) {
            state.wallets.set(id, { ...(state.wallets.get(id) ?? {}), ...data });
          }
          if (ref.path.startsWith("reward_accounts/")) {
            state.rewardAccounts.set(id, { ...(state.rewardAccounts.get(id) ?? {}), ...data });
          }
        },
        set: (ref: { path: string }, data: Record<string, unknown>) => {
          const [, id] = ref.path.split("/");
          if (ref.path.startsWith("ledger/")) {
            state.ledger.set(id, data);
          }
          if (ref.path.startsWith("reward_accounts/")) {
            state.rewardAccounts.set(id, data);
          }
        }
      };
      return callback(transaction);
    }
  };

  return {
    db,
    FieldValue: { serverTimestamp: () => "SERVER_TIMESTAMP" }
  };
});

vi.mock("../../backend/src/middleware/auth.js", () => ({
  requireAuth: (req: express.Request & { user?: unknown }, res: express.Response, next: express.NextFunction) => {
    const authorization = req.header("authorization") ?? "";
    const token = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
    if (!token) {
      res.status(401).json({ error: "Missing bearer token" });
      return;
    }
    req.user = {
      uid: token === "non-admin-token" ? "user-1" : "admin-1",
      email: `${token}@example.com`
    };
    next();
  }
}));

import { applyLedgerEntry } from "../../backend/src/services/ledgerService.js";
import walletRouter from "../../backend/src/routes/wallet.js";

beforeEach(() => {
  state.wallets.clear();
  state.ledger.clear();
  state.rewardAccounts.clear();
  state.users.clear();
  state.users.set("admin-1", { role: "admin" });
  state.users.set("user-1", { role: "user" });
  state.wallets.set("test-user", {
    userId: "test-user",
    giftCredit: 0,
    piAsset: "0.000000",
    withdrawableReward: 0
  });
  state.rewardAccounts.set("test-user", {
    uid: "test-user",
    asset: "PI",
    minimumWithdrawal: 1,
    status: "active"
  });
});

describe("ledger service", () => {
  it("keeps reward credit and debit consistent with the wallet-only balance", async () => {
    await applyLedgerEntry({
      userId: "test-user",
      type: "reward",
      direction: "credit",
      amount: 25,
      idempotencyKey: "reward-credit-001"
    });

    expect(state.wallets.get("test-user")?.withdrawableReward).toBe(25);
    expect(state.rewardAccounts.get("test-user")).not.toHaveProperty("rewardAvailable");
    expect(state.rewardAccounts.get("test-user")).not.toHaveProperty("availableReward");

    await applyLedgerEntry({
      userId: "test-user",
      type: "reward",
      direction: "debit",
      amount: 10,
      idempotencyKey: "reward-debit-001"
    });

    expect(state.wallets.get("test-user")?.withdrawableReward).toBe(15);
    expect(state.rewardAccounts.get("test-user")).not.toHaveProperty("withdrawnReward");
  });

  it("credits gift_credit 100 and creates ledger entry", async () => {
    await applyLedgerEntry({
      userId: "test-user",
      type: "gift_credit",
      direction: "credit",
      amount: 100,
      idempotencyKey: "gift-credit-001"
    });

    expect(state.wallets.get("test-user")?.giftCredit).toBe(100);
    expect(state.ledger.has("gift-credit-001")).toBe(true);
  });

  it("replays the same idempotencyKey without changing wallet", async () => {
    await applyLedgerEntry({
      userId: "test-user",
      type: "gift_credit",
      direction: "credit",
      amount: 100,
      idempotencyKey: "gift-replay-001"
    });

    const replay = await applyLedgerEntry({
      userId: "test-user",
      type: "gift_credit",
      direction: "credit",
      amount: 100,
      idempotencyKey: "gift-replay-001"
    });

    expect(replay).toHaveProperty("duplicated", true);
    expect(state.wallets.get("test-user")?.giftCredit).toBe(100);
  });

  it("returns 409 and leaves wallet unchanged for overdraft", async () => {
    await expect(applyLedgerEntry({
      userId: "test-user",
      type: "gift_credit",
      direction: "debit",
      amount: 9999,
      idempotencyKey: "gift-overdraft-001"
    })).rejects.toMatchObject({ status: 409 });

    expect(state.wallets.get("test-user")?.giftCredit).toBe(0);
  });

  it("preserves pi_asset precision and replay behavior", async () => {
    await applyLedgerEntry({
      userId: "test-user",
      type: "pi_asset",
      direction: "credit",
      amount: "1.234567",
      idempotencyKey: "pi-credit-001"
    });
    expect(state.wallets.get("test-user")?.piAsset).toBe("1.234567");

    await applyLedgerEntry({
      userId: "test-user",
      type: "pi_asset",
      direction: "debit",
      amount: "0.234567",
      idempotencyKey: "pi-debit-001"
    });
    expect(state.wallets.get("test-user")?.piAsset).toBe("1.000000");

    const replay = await applyLedgerEntry({
      userId: "test-user",
      type: "pi_asset",
      direction: "debit",
      amount: "0.234567",
      idempotencyKey: "pi-debit-001"
    });
    expect(replay).toHaveProperty("duplicated", true);
    expect(state.wallets.get("test-user")?.piAsset).toBe("1.000000");
  });
});

describe("wallet ledger HTTP authorization", () => {
  const app = express();
  app.use(express.json());
  app.use("/api/wallet", walletRouter);

  it("returns 401 without a token", async () => {
    const response = await request(app)
      .post("/api/wallet/ledger")
      .send({
        userId: "test-user",
        type: "gift_credit",
        direction: "credit",
        amount: 100,
        idempotencyKey: "http-unauthorized"
      });

    expect(response.status).toBe(401);
  });

  it("returns 403 for a non-admin user", async () => {
    const response = await request(app)
      .post("/api/wallet/ledger")
      .set("Authorization", "Bearer non-admin-token")
      .send({
        userId: "test-user",
        type: "gift_credit",
        direction: "credit",
        amount: 100,
        idempotencyKey: "http-user"
      });

    expect(response.status).toBe(403);
  });

  it("returns 409 for an overdraft from an admin", async () => {
    const response = await request(app)
      .post("/api/wallet/ledger")
      .set("Authorization", "Bearer admin-token")
      .send({
        userId: "test-user",
        type: "gift_credit",
        direction: "debit",
        amount: 9999,
        idempotencyKey: "http-overdraft"
      });

    expect(response.status).toBe(409);
  });
});
