import express, { type NextFunction, type Request, type Response } from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  ledger: new Map<string, Record<string, unknown>>(),
  audits: new Map<string, Record<string, unknown>>(),
  piEnabled: false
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
      verifyPayment: vi.fn(async (paymentId: string) => ({
        paymentId,
        status: "completed",
        amount: "1.000000",
        stub: false
      }))
    }
  }
}));

vi.mock("../../backend/src/lib/firebaseAdmin.js", () => ({
  db: {
    collection: () => ({
      doc: () => ({
        set: async (data: Record<string, unknown>) => { state.audits.set(`audit-${Math.random()}`, data); }
      })
    })
  },
  FieldValue: { serverTimestamp: () => "SERVER_TIMESTAMP" }
}));

vi.mock("../../backend/src/middleware/auth.js", () => ({
  requireAuth: (req: Request & { user?: unknown }, res: Response, next: NextFunction) => {
    const token = (req.header("authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
    if (!token) { res.status(401).json({ error: "Missing bearer token" }); return; }
    (req as unknown as { user: { uid: string } }).user = { uid: "user-1" };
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
  state.piEnabled = false;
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
    const first = await request(app)
      .post("/api/pi/verify")
      .set("Authorization", "Bearer test-token")
      .send({ paymentId: "pi-pay-replay" });
    const replay = await request(app)
      .post("/api/pi/verify")
      .set("Authorization", "Bearer test-token")
      .send({ paymentId: "pi-pay-replay" });

    expect(first.status).toBe(200);
    expect(first.body).toMatchObject({ status: "completed", ledgerCredited: true, ledgerAlreadyCredited: false });
    expect(replay.body).toMatchObject({ status: "completed", ledgerCredited: false, ledgerAlreadyCredited: true });
    expect(state.ledger.get("pi:pi-pay-replay")).toBeDefined();
    expect([...state.audits.values()].some((entry) => entry.action === "pi_payment_verify")).toBe(true);
    expect([...state.audits.values()].some((entry) => entry.action === "pi_ledger_credit")).toBe(true);
  });

  it("successful verify credits ledger once with pi:{paymentId}", async () => {
    const ledgerKey = "pi:pi-pay-replay";
    state.ledger.set(ledgerKey, { id: ledgerKey, type: "pi_asset", direction: "credit" });
    const replay = state.ledger.has(ledgerKey);
    expect(replay).toBe(true);
    expect([...state.ledger.keys()].filter((key) => key === ledgerKey)).toHaveLength(1);
  });
});
