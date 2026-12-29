import express, { type NextFunction, type Request, type Response } from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  users: new Map<string, Record<string, unknown>>(),
  threads: new Map<string, Record<string, unknown>>(),
  messages: new Map<string, Record<string, unknown>>(),
  friendships: new Map<string, Record<string, unknown>>()
}));

vi.mock("../../backend/src/lib/firebaseAdmin.js", () => {
  const collectionMap = (collection: string) => collection === "users"
    ? state.users
    : collection === "friendships" ? state.friendships : state.threads;
  const reference = (path: string) => {
    const segments = path.split("/");
    const id = segments[segments.length - 1];
    const getValue = () => {
      if (segments[0] === "friendships") return state.friendships.get(`${segments[1]}/${segments[3]}`);
      if (segments[0] === "chat_threads" && segments[2] === "messages") return state.messages.get(`${segments[1]}/${segments[3]}`);
      return collectionMap(segments[0]).get(id);
    };
    const setValue = (data: Record<string, unknown>) => {
      if (segments[0] === "friendships") state.friendships.set(`${segments[1]}/${segments[3]}`, data);
      else if (segments[0] === "chat_threads" && segments[2] === "messages") state.messages.set(`${segments[1]}/${segments[3]}`, data);
      else collectionMap(segments[0]).set(id, data);
    };
    return {
      id,
      path,
      collection: (nested: string) => collection(`${path}/${nested}`),
      get: async () => {
        const value = getValue();
        return { exists: Boolean(value), id, data: () => value };
      },
      set: async (data: Record<string, unknown>) => setValue(data),
      update: async (data: Record<string, unknown>) => setValue({ ...(getValue() ?? {}), ...data })
    };
  };
  const collection = (path: string) => ({
    doc: (id?: string) => reference(`${path}/${id ?? `message-${Math.random().toString(36).slice(2)}`}`),
    orderBy: () => ({
      limit: () => ({
        get: async () => ({
          docs: [...state.messages.entries()]
            .filter(([key]) => key.startsWith(`${path.split("/")[1]}/`))
            .map(([key, data]) => ({ id: key.split("/")[1], data: () => data }))
        })
      })
    })
  });
  const db = {
    collection,
    runTransaction: async (callback: (transaction: unknown) => unknown) => {
      const writes: Array<{ operation: "set" | "update"; path: string; data: Record<string, unknown> }> = [];
      const transaction = {
        get: (ref: { get: () => Promise<{ exists: boolean; data: () => Record<string, unknown> | undefined }> }) => ref.get(),
        set: (ref: { path: string }, data: Record<string, unknown>) => writes.push({ operation: "set", path: ref.path, data }),
        update: (ref: { path: string }, data: Record<string, unknown>) => writes.push({ operation: "update", path: ref.path, data })
      };
      const result = await callback(transaction);
      for (const write of writes) {
        const ref = reference(write.path);
        if (write.operation === "set") await ref.set(write.data);
        else await ref.update(write.data);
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
    const uid = token === "user-b" ? "user-b" : token === "user-c" ? "user-c" : "user-a";
    (req as unknown as { user: { uid: string } }).user = { uid };
    next();
  }
}));

import chatRouter from "../../backend/src/routes/chat.js";

const app = express();
app.use(express.json());
app.use("/api/chat", chatRouter);

beforeEach(() => {
  state.users.clear();
  state.threads.clear();
  state.messages.clear();
  state.friendships.clear();
  state.users.set("user-a", { displayName: "Alya" });
  state.users.set("user-b", { displayName: "Bima" });
  state.friendships.set("user-a/user-b", { uid: "user-b" });
  state.friendships.set("user-b/user-a", { uid: "user-a" });
});

describe("chat backend", () => {
  it("creates or returns a direct thread", async () => {
    const first = await request(app).post("/api/chat/threads").set("Authorization", "Bearer user-a").send({ otherUserId: "user-b" });
    expect(first.status).toBe(200);
    expect(state.threads.size).toBe(1);
  });

  it("sends a message and lists it", async () => {
    const created = await request(app).post("/api/chat/threads").set("Authorization", "Bearer user-a").send({ otherUserId: "user-b" });
    const sent = await request(app).post(`/api/chat/threads/${created.body.id}/messages`).set("Authorization", "Bearer user-a").send({ text: "Halo Bima" });
    expect(sent.status).toBe(200);
    const listed = await request(app).get(`/api/chat/threads/${created.body.id}/messages`).set("Authorization", "Bearer user-a");
    expect(listed.status).toBe(200);
  });

  it("returns 403 for a non-participant", async () => {
    const created = await request(app).post("/api/chat/threads").set("Authorization", "Bearer user-a").send({ otherUserId: "user-b" });
    const response = await request(app).get(`/api/chat/threads/${created.body.id}/messages`).set("Authorization", "Bearer user-c");
    expect(response.status).toBe(403);
  });

  it("denies thread creation for a user who is not a friend", async () => {
    state.friendships.clear();
    const response = await request(app)
      .post("/api/chat/threads")
      .set("Authorization", "Bearer user-a")
      .send({ otherUserId: "user-b" });
    expect(response.status).toBe(403);
    expect(response.body.code).toBe("NOT_FRIENDS");
    expect(state.threads.size).toBe(0);
  });

  it("denies existing thread access after either friendship record is removed", async () => {
    const created = await request(app)
      .post("/api/chat/threads")
      .set("Authorization", "Bearer user-a")
      .send({ otherUserId: "user-b" });
    state.friendships.delete("user-a/user-b");
    state.friendships.delete("user-b/user-a");

    const openAgain = await request(app)
      .post("/api/chat/threads")
      .set("Authorization", "Bearer user-a")
      .send({ otherUserId: "user-b" });
    const read = await request(app)
      .get(`/api/chat/threads/${created.body.id}/messages`)
      .set("Authorization", "Bearer user-a");
    const send = await request(app)
      .post(`/api/chat/threads/${created.body.id}/messages`)
      .set("Authorization", "Bearer user-a")
      .send({ text: "Pesan setelah unfriend" });

    expect(openAgain.status).toBe(403);
    expect(openAgain.body.code).toBe("NOT_FRIENDS");
    expect(read.status).toBe(403);
    expect(read.body.code).toBe("NOT_FRIENDS");
    expect(send.status).toBe(403);
    expect(send.body.code).toBe("NOT_FRIENDS");
    expect(state.messages.size).toBe(0);
  });
});
