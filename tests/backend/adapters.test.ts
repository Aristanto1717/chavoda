import express, { type NextFunction, type Request, type Response } from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  notifications: new Map<string, Record<string, unknown>>()
}));

vi.mock("../../backend/src/lib/firebaseAdmin.js", () => {
  const db = {
    collection: () => ({
      doc: (userId: string) => ({
        collection: () => ({
          doc: (notificationId = `notification-${Math.random().toString(36).slice(2)}`) => ({
            id: notificationId,
            set: async (data: Record<string, unknown>) => {
              const key = `${userId}/${notificationId}`;
              state.notifications.set(key, data);
            }
          }),
          orderBy: () => ({ limit: () => ({ get: async () => ({ docs: [] }) }) })
        })
      })
    })
  };

  return {
    db,
    FieldValue: { serverTimestamp: () => "SERVER_TIMESTAMP" }
  };
});

vi.mock("../../backend/src/middleware/auth.js", () => ({
  requireAuth: (req: Request & { user?: unknown }, res: Response, next: NextFunction) => {
    const token = (req.header("authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
    if (!token) {
      res.status(401).json({ error: "Missing bearer token" });
      return;
    }
    next();
  }
}));

vi.mock("livekit-server-sdk", () => ({
  AccessToken: class {
    addGrant(_grant: unknown) {}
    async toJwt() { return "livekit-real-token"; }
  },
  RoomServiceClient: class {
    async createRoom(input: { name: string }) { return { sid: "lk-room-1", name: input.name }; }
    async listParticipants(roomName: string) {
      return roomName === "room-participant" ? [{ identity: "user-1" }] : [];
    }
    async deleteRoom() {}
  }
}));

import { createLiveKitAdapter, liveKitParticipantPresent } from "../../backend/src/services/adapters/livekitAdapter.js";
import { createNotificationAdapter } from "../../backend/src/services/adapters/notificationAdapter.js";
import { createPiAdapter, AdapterDisabledError } from "../../backend/src/services/adapters/piAdapter.js";
import servicesRouter from "../../backend/src/routes/services.js";
import piRouter from "../../backend/src/routes/pi.js";

beforeEach(() => {
  state.notifications.clear();
});

describe("adapter layer", () => {
  it("Pi adapter is disabled by default", async () => {
    const pi = createPiAdapter(false);
    await expect(pi.getBalance("user-1")).rejects.toBeInstanceOf(AdapterDisabledError);
  });

  it("LiveKit stub creates a stub room and token", async () => {
    const livekit = createLiveKitAdapter(false);
    const room = await livekit.createRoom({ roomName: "room-1" });
    const token = await livekit.createToken({ roomName: "room-1", identity: "user-1", ttlSeconds: 60 });
    expect(room.stub).toBe(true);
    expect(room.roomId).toMatch(/^stub-/);
    expect(token.stub).toBe(true);
    expect(token.token).toMatch(/^stub-/);
  });

  it("POST /api/pi/payment returns 503 when Pi is disabled", async () => {
    const app = express();
    app.use(express.json());
    app.use("/api/pi", piRouter);
    const response = await request(app)
      .post("/api/pi/payment")
      .set("Authorization", "Bearer test-token")
      .send({ amount: "1.000000", memo: "Test", idempotencyKey: "pi-test-001" });
    expect(response.status).toBe(503);
  });

  it("enabled LiveKit adapter returns an SDK token without network calls", async () => {
    process.env.LIVEKIT_API_KEY = "lk-key";
    process.env.LIVEKIT_API_SECRET = "lk-secret-long-enough-for-jwt";
    process.env.LIVEKIT_URL = "wss://livekit.example";
    const livekit = createLiveKitAdapter(true);
    const token = await livekit.createToken({ roomName: "room-enabled", identity: "user-1", ttlSeconds: 60 });
    expect(token.stub).toBe(false);
    expect(token.token).toMatch(/^eyJ/);
  });

  it("LiveKit participant verification is disabled for the stub adapter", async () => {
    const livekit = createLiveKitAdapter(false);
    await expect(livekit.hasParticipant({ roomName: "room-participant", identity: "user-1" })).resolves.toBe(false);
  });

  it("enabled LiveKit participant semantics match exact server identity", () => {
    expect(liveKitParticipantPresent([{ identity: "user-1" }], "user-1")).toBe(true);
    expect(liveKitParticipantPresent([{ identity: "user-2" }], "user-1")).toBe(false);
    expect(liveKitParticipantPresent([], "user-1")).toBe(false);
  });

  it("enabled Pi adapter uses mocked fetch", async () => {
    process.env.PI_API_KEY = "pi-key";
    process.env.PI_API_BASE_URL = "https://pi.example";
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ paymentId: "pi-pay-1", status: "pending", amount: "1.000000" }), { status: 200, headers: { "Content-Type": "application/json" } })));
    const pi = createPiAdapter(true);
    const result = await pi.createPayment({ uid: "user-1", amount: "1.000000", memo: "Test", idempotencyKey: "pi-test-001" });
    expect(result).toEqual({ paymentId: "pi-pay-1", status: "pending", amount: "1.000000", stub: false });
    vi.unstubAllGlobals();
  });

  it("notification adapter stores an item in Firestore", async () => {
    const notification = createNotificationAdapter(true, false);
    const result = await notification.send({
      userId: "user-1",
      title: "Chavoda",
      body: "Tes notifikasi",
      data: { type: "test" }
    });
    expect(result.notificationId).toBeTruthy();
    expect([...state.notifications.values()].some((item) => item.title === "Chavoda")).toBe(true);
  });

  it("push disabled keeps notification in-app without FCM delivery", async () => {
    const notification = createNotificationAdapter(true, false);
    const result = await notification.send({
      userId: "user-1",
      title: "Fallback in-app",
      body: "Tetap tersimpan",
      data: { type: "fallback" }
    });
    expect(result.notificationId).toBeTruthy();
    expect([...state.notifications.values()].some((item) => item.body === "Tetap tersimpan")).toBe(true);
  });

  it("GET /api/services/status returns the service shape", async () => {
    const app = express();
    app.use("/api/services", servicesRouter);
    const response = await request(app)
      .get("/api/services/status")
      .set("Authorization", "Bearer test-token");

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      pi: { enabled: false, stub: true },
      livekit: { enabled: false, stub: true },
      notifications: { enabled: false, stub: true },
      push: { enabled: false, stub: true }
    });
  });
});
