import express, { type NextFunction, type Request, type Response } from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  users: new Map<string, Record<string, unknown>>(),
  threads: new Map<string, Record<string, unknown>>(),
  messages: new Map<string, Record<string, unknown>>()
}));

vi.mock("../../backend/src/lib/firebaseAdmin.js", () => {
  const collectionMap = (collection: string) => collection === "users" ? state.users : state.threads;
  const db = {
    collection: (collection: string) => ({
      doc: (id?: string) => {
        const resolvedId = id ?? `thread-${Math.random().toString(36).slice(2)}`;
        return {
          id: resolvedId,
          collection: (nested: string) => ({
            doc: (messageId?: string) => {
              const resolvedMessageId = messageId ?? `message-${Math.random().toString(36).slice(2)}`;
              return {
                id: resolvedMessageId,
                set: async (data: Record<string, unknown>) => state.messages.set(`${resolvedId}/${resolvedMessageId}`, data)
              };
            },
            orderBy: () => ({ limit: () => ({ get: async () => ({ docs: [...state.messages.entries()].filter(([key]) => key.startsWith(`${resolvedId}/`)).map(([key, data]) => ({ id: key.split("/")[1], data: () => data })) }) }) })
          }),
          get: async () => {
            const value = collectionMap(collection).get(resolvedId);
            return { exists: Boolean(value), id: resolvedId, data: () => value };
          },
          set: async (data: Record<string, unknown>) => collectionMap(collection).set(resolvedId, data),
          update: async (data: Record<string, unknown>) => collectionMap(collection).set(resolvedId, { ...(collectionMap(collection).get(resolvedId) ?? {}), ...data })
        };
      }
    }),
    runTransaction: async (callback: (transaction: unknown) => unknown) => {
      const writes: Array<{ operation: "set" | "update"; id: string; data: Record<string, unknown> }> = [];
      const transaction = {
        set: (reference: { id: string }, data: Record<string, unknown>) => writes.push({ operation: "set", id: reference.id, data }),
        update: (reference: { id: string }, data: Record<string, unknown>) => writes.push({ operation: "update", id: reference.id, data })
      };
      await callback(transaction);
      for (const write of writes) {
        if (write.operation === "set") {
          const key = write.data.senderId ? `thread/${write.id}` : write.id;
          if (write.data.senderId) state.messages.set(key, write.data);
        } else {
          const thread = [...state.threads.entries()].find(([key]) => write.id.includes(key));
          if (thread) state.threads.set(thread[0], { ...thread[1], ...write.data });
        }
      }
      return undefined;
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
  state.users.set("user-a", { displayName: "Alya" });
  state.users.set("user-b", { displayName: "Bima" });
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
});
