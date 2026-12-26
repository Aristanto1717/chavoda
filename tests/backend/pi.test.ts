import express, { type NextFunction, type Request, type Response } from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  ledger: new Map<string, Record<string, unknown>>(),
  audits: new Map<string, Record<string, unknown>>(),
  payments: new Map<string, Record<string, unknown>>(),
  piEnabled: false,
  verifyResult: { status: "completed", amount: "1.000000" }
}));

vi.mock("../../backend/src/services/adapters/index.js", () => ({
  adapterStatus: {
    pi: { get enabled() { return state.piEnabled; }, stub: true }
  },
  adapters: {
    pi: {
      createPayment: vi.fn(async (input: Record<string, unknown>) => ({
        paymentId: "pi-pay-mock",
        status: "pending",
        amount: String(input.amount),
        stub: false,
        paymentUrl: "https://sandbox.mine.pi/pay/pi-pay-mock",
        qrCodeUrl: "https://sandbox.mine.pi/qr/pi-pay-mock",
        instruction: "Selesaikan pembayaran di aplikasi Pi."
      })),
      verifyPayment: vi.fn(async (paymentId: string) => ({ paymentId, ...state.verifyResult, stub: false }))
    }
  }
}));

vi.mock("../../backend/src/lib/firebaseAdmin.js", () => ({
  db: {
    collection: (collectionName: string) => ({
      doc: (id = `audit-${Math.random()}`) => ({
        id,
        get: async () => {
          const value = collectionName === "pi_payments" ? state.payments.get(id) : undefined;
          return { exists: value !== undefined, data: () => value };
        },
        set: async (data: Record<string, unknown>) => {
          if (collectionName === "pi_payments") state.payments.set(id, data);
          else state.audits.set(id, data);
        },
        update: async (data: Record<string, unknown>) => {
          const value = collectionName === "pi_payments" ? state.payments.get(id) : undefined;
          if (collectionName === "pi_payments" && value) state.payments.set(id, { ...value, ...data });
        }
      })
    }),
    runTransaction: async (callback: (transaction: {
      get: (reference: { get: () => Promise<unknown> }) => Promise<unknown>;
      set: (reference: { set: (data: Record<string, unknown>) => Promise<void> }, data: Record<string, unknown>) => void;
    }) => Promise<unknown>) => callback({
      get: (reference) => reference.get(),
      set: (reference, data) => { void reference.set(data); }
    })
  },
  FieldValue: { serverTimestamp: () => "SERVER_TIMESTAMP" }
}));

vi.mock("../../backend/src/middleware/auth.js", () => ({
  requireAuth: (req: Request & { user?: unknown }, res: Response, next: NextFunction) => {
    const token = (req.header("authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
    if (!token) { res.status(401).json({ error: "Missing bearer token" }); return; }
    const uid = token === "other-user-token" ? "user-2" : "user-1";
    (req as unknown as { user: { uid: string } }).user = { uid };
    next();
  }
}));

vi.mock("../../backend/src/services/ledgerService.js", () => ({
  getWallet: vi.fn(async () => null),
  applyLedgerEntry: vi.fn(async (input: Record<string, unknown>) => {
    const key = String(input.idempotencyKey);
    if (state.ledger.has(key)) return { duplicated: true, entry: state.ledger.get(key) };
    state.ledger.set(key, input);
    return input;
  })
}));

import piRouter from "../../backend/src/routes/pi.js";
import { createPiAdapter } from "../../backend/src/services/adapters/piAdapter.js";

beforeEach(() => {
  state.ledger.clear();
  state.audits.clear();
  state.payments.clear();
  state.piEnabled = false;
  state.verifyResult = { status: "completed", amount: "1.000000" };
  delete process.env.PI_API_KEY;
  delete process.env.PI_API_BASE_URL;
  delete process.env.PI_WALLET_PRIVATE_SEED;
});

describe("Pi staging adapter", () => {
  it("returns 503 when Pi feature is disabled", async () => {
    const app = express();
    app.use(express.json());
    app.use("/api/pi", piRouter);
    const response = await request(app).post("/api/pi/payment").set("Authorization", "Bearer test-token").send({ amount: "1.000000", memo: "Test", idempotencyKey: "pi-test-001" });
    expect(response.status).toBe(503);
  });

  it("enabled adapter creates and verifies mock payment", async () => {
    process.env.PI_API_KEY = "pi-key";
    process.env.PI_API_BASE_URL = "https://pi.example";
    process.env.PI_WALLET_PRIVATE_SEED = "not-used-or-logged";
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      return new Response(JSON.stringify(method === "POST" ? { paymentId: "pi-pay-1", status: "pending", amount: "1.000000" } : { status: "completed", amount: "1.000000" }), { status: 200, headers: { "Content-Type": "application/json" } });
    }));

    const adapter = createPiAdapter(true);
    const payment = await adapter.createPayment({ uid: "user-1", amount: "1.000000", memo: "Test", idempotencyKey: "pi-test-001" });
    const verified = await adapter.verifyPayment(payment.paymentId);
    expect(payment.stub).toBe(false);
    expect(verified.stub).toBe(false);
    expect(verified.status).toBe("completed");
    vi.unstubAllGlobals();
  });

  it("enabled route creates payment instructions and audits the action", async () => {
    state.piEnabled = true;
    const app = express();
    app.use(express.json());
    app.use("/api/pi", piRouter);
    const response = await request(app)
      .post("/api/pi/payment")
      .set("Authorization", "Bearer test-token")
      .send({ amount: "1.000000", memo: "Sandbox top up", idempotencyKey: "pi-route-001" });

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      paymentId: "pi-pay-mock",
      status: "pending",
      stub: false,
      paymentUrl: "https://sandbox.mine.pi/pay/pi-pay-mock",
      instruction: "Selesaikan pembayaran di aplikasi Pi."
    });
    expect([...state.audits.values()].some((entry) => entry.action === "pi_payment_create")).toBe(true);
  });

  it("successful verify credits pi ledger once and writes verify/ledger audits", async () => {
    state.piEnabled = true;
    const app = express();
    app.use(express.json());
    app.use("/api/pi", piRouter);
    await request(app)
      .post("/api/pi/payment")
      .set("Authorization", "Bearer test-token")
      .send({ amount: "1.000000", memo: "Replay test", idempotencyKey: "pi-replay-001" });
    const first = await request(app)
      .post("/api/pi/verify")
      .set("Authorization", "Bearer test-token")
      .send({ paymentId: "pi-pay-mock" });
    const replay = await request(app)
      .post("/api/pi/verify")
      .set("Authorization", "Bearer test-token")
      .send({ paymentId: "pi-pay-mock" });

    expect(first.status).toBe(200);
    expect(first.body).toMatchObject({ status: "completed", ledgerCredited: true, ledgerAlreadyCredited: false });
    expect(replay.body).toMatchObject({ status: "completed", ledgerCredited: false, ledgerAlreadyCredited: true });
    expect(state.ledger.get("pi:pi-pay-mock")).toBeDefined();
    expect([...state.audits.values()].some((entry) => entry.action === "pi_payment_verify")).toBe(true);
    expect([...state.audits.values()].some((entry) => entry.action === "pi_ledger_credit")).toBe(true);
  });

  it("stores payment ownership and request data when creating a payment", async () => {
    state.piEnabled = true;
    const app = express();
    app.use(express.json());
    app.use("/api/pi", piRouter);
    const response = await request(app)
      .post("/api/pi/payment")
      .set("Authorization", "Bearer test-token")
      .send({ amount: "1.000000", memo: "Owned payment", idempotencyKey: "pi-owned-001" });

    expect(response.status).toBe(200);
    expect(state.payments.get("pi-pay-mock")).toMatchObject({
      paymentId: "pi-pay-mock",
      uid: "user-1",
      amount: "1.000000",
      memo: "Owned payment",
      idempotencyKey: "pi-owned-001",
      status: "pending",
      createdAt: "SERVER_TIMESTAMP",
      updatedAt: "SERVER_TIMESTAMP"
    });
  });

  it("rejects verifying a payment owned by another user without crediting", async () => {
    state.piEnabled = true;
    const app = express();
    app.use(express.json());
    app.use("/api/pi", piRouter);
    await request(app)
      .post("/api/pi/payment")
      .set("Authorization", "Bearer test-token")
      .send({ amount: "1.000000", memo: "Owner only", idempotencyKey: "pi-owner-001" });

    const response = await request(app)
      .post("/api/pi/verify")
      .set("Authorization", "Bearer other-user-token")
      .send({ paymentId: "pi-pay-mock" });

    expect(response.status).toBe(403);
    expect(state.ledger.size).toBe(0);
  });

  it("returns 404 when the payment record does not exist", async () => {
    state.piEnabled = true;
    const app = express();
    app.use(express.json());
    app.use("/api/pi", piRouter);
    const response = await request(app)
      .post("/api/pi/verify")
      .set("Authorization", "Bearer test-token")
      .send({ paymentId: "missing-payment" });

    expect(response.status).toBe(404);
    expect(state.ledger.size).toBe(0);
  });

  it("rejects a verified amount that differs from the requested amount", async () => {
    state.piEnabled = true;
    state.verifyResult = { status: "completed", amount: "2.000000" };
    const app = express();
    app.use(express.json());
    app.use("/api/pi", piRouter);
    await request(app)
      .post("/api/pi/payment")
      .set("Authorization", "Bearer test-token")
      .send({ amount: "1.000000", memo: "Amount check", idempotencyKey: "pi-amount-001" });

    const response = await request(app)
      .post("/api/pi/verify")
      .set("Authorization", "Bearer test-token")
      .send({ paymentId: "pi-pay-mock" });

    expect(response.status).toBe(409);
    expect(state.payments.get("pi-pay-mock")?.status).toBe("failed");
    expect(state.ledger.size).toBe(0);
  });
});
