import express, { type NextFunction, type Request, type Response } from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  rooms: new Map<string, Record<string, unknown>>(),
  queue: new Map<string, Record<string, unknown>>(),
  users: new Map<string, Record<string, unknown>>(),
  members: new Map<string, Record<string, unknown>>()
}));

vi.mock("../../backend/src/lib/firebaseAdmin.js", () => {
  const collectionMap = (collection: string) => {
    if (collection === "voice_rooms") return state.rooms;
    if (collection === "match_queue") return state.queue;
    if (collection === "members") return state.members;
    return state.users;
  };

  const reference = (collection: string, id: string) => ({ path: `${collection}/${id}` });
  const db = {
    collection: (collection: string) => ({
      doc: (id?: string) => {
        const resolvedId = id ?? `auto-${Math.random().toString(36).slice(2)}`;
        const path = `${collection}/${resolvedId}`;
        return {
          ...reference(collection, resolvedId),
          id: resolvedId,
          collection: (nested: string) => ({
            doc: (nestedId: string) => ({
              ...reference(nested, nestedId),
              id: nestedId,
              path: `${path}/${nested}/${nestedId}`,
              get: async () => {
                const value = state.members.get(`${resolvedId}/${nestedId}`);
                return { exists: Boolean(value), id: nestedId, data: () => value };
              }
            })
          }),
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
      const writes: Array<{ operation: "set" | "update" | "delete"; path: string; data: Record<string, unknown> }> = [];
      const transaction = {
        get: async (ref: { path: string }) => {
          const parts = ref.path.split("/");
          const collection = parts.length === 4 ? "members" : parts[0];
          const id = parts.length === 4 ? `${parts[1]}/${parts[3]}` : parts[1];
          const value = collectionMap(collection).get(id);
          return { exists: Boolean(value), id: parts[parts.length - 1], data: () => value };
        },
        set: (ref: { path: string }, data: Record<string, unknown>) => writes.push({ operation: "set", path: ref.path, data }),
        update: (ref: { path: string }, data: Record<string, unknown>) => writes.push({ operation: "update", path: ref.path, data }),
        delete: (ref: { path: string }) => writes.push({ operation: "delete", path: ref.path, data: {} })
      };
      const result = await callback(transaction);
      for (const write of writes) {
        const parts = write.path.split("/");
        const nestedMember = parts.length === 4;
        const collection = nestedMember ? "members" : parts[0];
        const id = nestedMember ? `${parts[1]}/${parts[3]}` : parts[1];
        const target = collectionMap(collection);
        if (write.operation === "delete") target.delete(id);
        else target.set(id, write.operation === "set" ? write.data : { ...(target.get(id) ?? {}), ...write.data });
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

vi.mock("../../backend/src/services/rewardRulesService.js", () => ({
  awardRoomActivity: vi.fn(async (input: { durationMinutes: number }) => input.durationMinutes >= 10 ? { id: "room-reward" } : null)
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
  state.members.clear();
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
    const replay = await request(app).post(`/api/voice/rooms/${created.body.id}/join`).set("Authorization", "Bearer user-b").send();
    expect(joined.status).toBe(200);
    expect(joined.body.listenerCount).toBe(2);
    expect(replay.body.listenerCount).toBe(2);
  });

  it("requires room membership and server-measured time for heartbeat rewards", async () => {
    const created = await request(app).post("/api/voice/rooms").set("Authorization", "Bearer user-a").send({ name: "Chat", topic: "Ngobrol", category: "chat" });
    const outsider = await request(app).post(`/api/voice/rooms/${created.body.id}/heartbeat`).set("Authorization", "Bearer user-b").send();
    const forged = await request(app).post(`/api/voice/rooms/${created.body.id}/heartbeat`).set("Authorization", "Bearer user-a").send({ durationMinutes: 240 });

    expect(outsider.status).toBe(403);
    expect(forged.status).toBe(400);

    const member = state.members.get(`${created.body.id}/user-a`);
    if (member) member.joinedAt = new Date(Date.now() - 11 * 60_000);
    const heartbeat = await request(app).post(`/api/voice/rooms/${created.body.id}/heartbeat`).set("Authorization", "Bearer user-a").send();
    expect(heartbeat.status).toBe(200);
    expect(heartbeat.body).toMatchObject({ awarded: false, durationMinutes: 11, rewardEligible: false });
  });

  it("only decrements listener count when the current user is a member", async () => {
    const created = await request(app).post("/api/voice/rooms").set("Authorization", "Bearer user-a").send({ name: "Chat", topic: "Ngobrol", category: "chat" });
    const outsiderLeave = await request(app).post(`/api/voice/rooms/${created.body.id}/leave`).set("Authorization", "Bearer user-b").send();
    const leave = await request(app).post(`/api/voice/rooms/${created.body.id}/leave`).set("Authorization", "Bearer user-a").send();
    expect(outsiderLeave.status).toBe(409);
    expect(leave.status).toBe(200);
    expect(leave.body.listenerCount).toBe(0);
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
    expect(state.members.size).toBe(2);
    const leave = await request(app).post("/api/match/leave").set("Authorization", "Bearer user-a").send();
    expect(leave.status).toBe(200);
    expect(state.members.size).toBe(1);
    expect(state.rooms.get(second.body.roomId)?.listenerCount).toBe(1);
  });

  it("room token returns LiveKit stub status", async () => {
    const created = await request(app).post("/api/voice/rooms").set("Authorization", "Bearer user-a").send({ name: "Stub Room", topic: "Test", category: "chat" });
    const response = await request(app).get(`/api/voice/rooms/${created.body.id}/token`).set("Authorization", "Bearer user-a");
    expect(response.status).toBe(200);
    expect(response.body.stub).toBe(true);
  });
});
