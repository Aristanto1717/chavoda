import express, { type NextFunction, type Request, type Response } from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  rooms: new Map<string, Record<string, unknown>>(),
  members: new Map<string, Record<string, unknown>>()
}));

vi.mock("livekit-server-sdk", () => ({
  AccessToken: class {
    addGrant(_grant: unknown) {}
    async toJwt() { return "mock-livekit-jwt"; }
  },
  RoomServiceClient: class {
    async createRoom(input: { name: string }) { return { sid: "mock-room-id", name: input.name }; }
    async deleteRoom() {}
  }
}));

vi.mock("../../backend/src/lib/firebaseAdmin.js", () => {
  const db = {
    collection: (collection: string) => ({
      doc: (id: string) => ({
        get: async () => {
          const value = collection === "voice_rooms" ? state.rooms.get(id) : undefined;
          return { exists: Boolean(value), id, data: () => value };
        },
        collection: () => ({
          doc: (uid: string) => ({
            get: async () => {
              const value = state.members.get(`${id}/${uid}`);
              return { exists: Boolean(value), id: uid, data: () => value };
            }
          })
        })
      })
    })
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

import voiceRouter from "../../backend/src/routes/voice.js";
import { createLiveKitAdapter } from "../../backend/src/services/adapters/livekitAdapter.js";

beforeEach(() => {
  state.rooms.clear();
  state.members.clear();
  state.rooms.set("room-1", { id: "room-1", name: "Test Room", category: "ngobrol", listenerCount: 1 });
  state.members.set("room-1/user-1", { uid: "user-1", joinedAt: new Date() });
  delete process.env.LIVEKIT_API_KEY;
  delete process.env.LIVEKIT_API_SECRET;
  delete process.env.LIVEKIT_URL;
});

describe("LiveKit staging adapter", () => {
  it("returns stub token while disabled", async () => {
    const adapter = createLiveKitAdapter(false);
    const token = await adapter.createToken({ roomName: "room-1", identity: "user-1", ttlSeconds: 60 });
    expect(token.stub).toBe(true);
    expect(token.token).toMatch(/^stub-/);

    const app = express();
    app.use(express.json());
    app.use("/api/voice", voiceRouter);
    const response = await request(app).get("/api/voice/rooms/room-1/token").set("Authorization", "Bearer test-token");
    expect(response.status).toBe(200);
    expect(response.body.stub).toBe(true);
  });

  it("returns real mock token while enabled", async () => {
    process.env.LIVEKIT_API_KEY = "lk-key";
    process.env.LIVEKIT_API_SECRET = "lk-secret-long-enough";
    process.env.LIVEKIT_URL = "wss://livekit.example";
    const adapter = createLiveKitAdapter(true);
    const token = await adapter.createToken({ roomName: "room-1", identity: "user-1", ttlSeconds: 60 });
    expect(token.stub).toBe(false);
    expect(token.url).toBe("wss://livekit.example");
    expect(token.token).toMatch(/^eyJ/);
  });
});
