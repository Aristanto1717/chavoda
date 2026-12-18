import express, { type NextFunction, type Request, type Response } from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  rooms: new Map<string, Record<string, unknown>>(),
  queue: new Map<string, Record<string, unknown>>(),
  users: new Map<string, Record<string, unknown>>()
}));

vi.mock("../../backend/src/lib/firebaseAdmin.js", () => {
  const collectionMap = (collection: string) => {
    if (collection === "voice_rooms") return state.rooms;
    if (collection === "match_queue") return state.queue;
    return state.users;
  };

  const reference = (collection: string, id: string) => ({ path: `${collection}/${id}` });
  const db = {
    collection: (collection: string) => ({
      doc: (id?: string) => {
        const resolvedId = id ?? `auto-${Math.random().toString(36).slice(2)}`;
        return {
          ...reference(collection, resolvedId),
          id: resolvedId,
          set: async (data: Record<string, unknown>) => { collectionMap(collection).set(resolvedId, data); },
          update: async (data: Record<string, unknown>) => { collectionMap(collection).set(resolvedId, { ...(collectionMap(collection).get(resolvedId) ?? {}), ...data }); },
          delete: async () => { collectionMap(collection).delete(resolvedId); },
          get: async () => {
            const value = collectionMap(collection).get(resolvedId);
            return { exists: Boolean(value), id: resolvedId, data: () => value };
          }
        };
      },
      where: (field: string, _operator: string, value: unknown) => {
        const filtered = () => [...collectionMap(collection).entries()].filter(([, data]) => data[field] === value);
        return { orderBy: () => ({ limit: (limit: number) => ({ get: async () => ({ docs: filtered().slice(0, limit).map(([id, data]) => ({ id, data: () => data })) }) }) }) };
      },
      orderBy: () => ({ limit: (limit: number) => ({ get: async () => ({ docs: [...collectionMap(collection).entries()].reverse().slice(0, limit).map(([id, data]) => ({ id, data: () => data })) }) }) })
    }),
    runTransaction: async (callback: (transaction: unknown) => unknown) => {
      const writes: Array<{ operation: "set" | "update"; path: string; data: Record<string, unknown> }> = [];
      const transaction = {
        get: async (ref: { path: string }) => {
          const [collection, id] = ref.path.split("/");
          const value = collectionMap(collection).get(id);
          return { exists: Boolean(value), id, data: () => value };
        },
        set: (ref: { path: string }, data: Record<string, unknown>) => writes.push({ operation: "set", path: ref.path, data }),
        update: (ref: { path: string }, data: Record<string, unknown>) => writes.push({ operation: "update", path: ref.path, data })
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
    (req as unknown as { user: { uid: string } }).user = { uid: token === "user-b" ? "user-b" : "user-a" };
    next();
  }
}));

import voiceRouter from "../../backend/src/routes/voice.js";
import matchRouter from "../../backend/src/routes/match.js";

const app = express();
app.use(express.json());
app.use("/api/voice", voiceRouter);
app.use("/api/match", matchRouter);

beforeEach(() => {
  state.rooms.clear();
  state.queue.clear();
  state.users.clear();
  state.users.set("user-a", { displayName: "Alya" });
  state.users.set("user-b", { displayName: "Bima" });
});

describe("voice rooms and random match", () => {
  it("creates a room and includes it in the room list", async () => {
    const created = await request(app).post("/api/voice/rooms").set("Authorization", "Bearer user-a").send({ name: "Musik Santai", topic: "Ngobrol musik", category: "music" });
    expect(created.status).toBe(200);
    const list = await request(app).get("/api/voice/rooms").set("Authorization", "Bearer user-a");
    expect(list.status).toBe(200);
    expect(list.body).toHaveLength(1);
  });

  it("increments listenerCount when joining", async () => {
    const created = await request(app).post("/api/voice/rooms").set("Authorization", "Bearer user-a").send({ name: "Chat", topic: "Ngobrol", category: "chat" });
    const joined = await request(app).post(`/api/voice/rooms/${created.body.id}/join`).set("Authorization", "Bearer user-b").send();
    expect(joined.status).toBe(200);
    expect(joined.body.listenerCount).toBe(2);
  });

  it("first match join returns waiting", async () => {
    const response = await request(app).post("/api/match/join").set("Authorization", "Bearer user-a").send();
    expect(response.status).toBe(200);
    expect(response.body.status).toBe("waiting");
  });

  it("second match join matches both users to the same room", async () => {
    await request(app).post("/api/match/join").set("Authorization", "Bearer user-a").send();
    const second = await request(app).post("/api/match/join").set("Authorization", "Bearer user-b").send();
    expect(second.status).toBe(200);
    expect(second.body.status).toBe("matched");
    expect(second.body.roomId).toBeTruthy();
    expect(state.queue.get("user-a")?.roomId).toBe(second.body.roomId);
    expect(state.queue.get("user-b")?.roomId).toBe(second.body.roomId);
  });

  it("room token returns LiveKit stub status", async () => {
    const created = await request(app).post("/api/voice/rooms").set("Authorization", "Bearer user-a").send({ name: "Stub Room", topic: "Test", category: "chat" });
    const response = await request(app).get(`/api/voice/rooms/${created.body.id}/token`).set("Authorization", "Bearer user-a");
    expect(response.status).toBe(200);
    expect(response.body.stub).toBe(true);
  });
});
