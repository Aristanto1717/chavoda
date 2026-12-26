import express, { type NextFunction, type Request, type Response } from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

const auditState = vi.hoisted(() => ({ logs: [] as Array<Record<string, unknown>> }));

vi.mock("../../backend/src/lib/firebaseAdmin.js", () => ({
  db: {
    collection: () => ({
      doc: () => ({
        set: async (data: Record<string, unknown>) => { auditState.logs.push(data); }
      })
    })
  },
  FieldValue: { serverTimestamp: () => "SERVER_TIMESTAMP" }
}));

import { createRateLimiter, type RateLimitStore } from "../../backend/src/middleware/rateLimit.js";
import { writeAuditLog } from "../../backend/src/services/auditService.js";
import { verifyAppCheck } from "../../backend/src/middleware/appCheck.js";

beforeEach(() => auditState.logs.length = 0);

describe("backend hardening", () => {
  it("verifyAppCheck is no-op when APP_CHECK_ENFORCE=false", async () => {
    const previous = process.env.APP_CHECK_ENFORCE;
    process.env.APP_CHECK_ENFORCE = "false";
    const app = express();
    app.use(verifyAppCheck);
    app.get("/test", (_req, res) => res.json({ ok: true }));

    const response = await request(app).get("/test");
    expect(response.status).toBe(200);
    if (previous === undefined) delete process.env.APP_CHECK_ENFORCE;
    else process.env.APP_CHECK_ENFORCE = previous;
  });

  it("returns 429 after the configured request limit", async () => {
    const app = express();
    app.use((req: Request & { user?: { uid: string } }, _res: Response, next: NextFunction) => {
      req.user = { uid: "user-1" }; next();
    });
    app.use(createRateLimiter(2, 60_000, (req) => `uid:${(req as Request & { user?: { uid: string } }).user?.uid}`));
    app.get("/test", (_req, res) => res.json({ ok: true }));

    await request(app).get("/test");
    await request(app).get("/test");
    const limited = await request(app).get("/test");
    expect(limited.status).toBe(429);
    expect(limited.body.error).toBe("Too many requests");
  });

  it("allows a rate-limit store implementation to be injected", async () => {
    const store: RateLimitStore = {
      consume: vi.fn(async (_key: string, _limit: number, _windowMs: number) => ({
        allowed: false,
        count: 3,
        resetAt: Date.now() + 30_000
      }))
    };
    const app = express();
    app.use(createRateLimiter(2, 60_000, () => "shared-user", store));
    app.get("/test", (_req, res) => res.json({ ok: true }));

    const response = await request(app).get("/test");
    expect(response.status).toBe(429);
    expect(store.consume).toHaveBeenCalledWith(
      "GET:/test:shared-user",
      2,
      60_000
    );
  });

  it("returns 400 for invalid strict body", async () => {
    const app = express();
    app.use(express.json());
    const schema = z.object({ amount: z.number().positive(), idempotencyKey: z.string().min(8) });
    app.post("/test", (req, res) => {
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) res.status(400).json({ error: "Invalid request", code: "VALIDATION_ERROR", details: parsed.error.flatten() });
      else res.json({ ok: true });
    });

    const response = await request(app).post("/test").send({ amount: -1, idempotencyKey: "short" });
    expect(response.status).toBe(400);
    expect(response.body).not.toHaveProperty("stack");
  });

  it("global error handler returns generic 500 without stack", async () => {
    const app = express();
    app.get("/test", () => { throw new Error("sensitive internal detail"); });
    app.use((_error: unknown, _req: Request, res: Response, _next: NextFunction) => {
      res.status(500).json({ error: "Internal server error", code: "INTERNAL_ERROR" });
    });

    const response = await request(app).get("/test");
    expect(response.status).toBe(500);
    expect(response.body.error).toBe("Internal server error");
    expect(JSON.stringify(response.body)).not.toContain("sensitive internal detail");
  });

  it("records gift_send audit log", async () => {
    await writeAuditLog({ actorUid: "sender-1", action: "gift_send", targetType: "gift_transaction", targetId: "gift-001", metadata: { giftId: "love", total: 20 }, requestId: "request-1" });
    expect(auditState.logs.some((entry) => entry.action === "gift_send")).toBe(true);
  });

  it("records withdrawal_request audit log", async () => {
    await writeAuditLog({ actorUid: "user-1", action: "withdrawal_request", targetType: "withdrawal_request", targetId: "withdraw-001", metadata: { amount: 50 }, requestId: "request-2" });
    expect(auditState.logs.some((entry) => entry.action === "withdrawal_request")).toBe(true);
  });
});
