import express, { type NextFunction, type Request, type Response } from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  users: new Map<string, Record<string, unknown>>(),
  requests: new Map<string, Record<string, unknown>>(),
  friendships: new Map<string, Record<string, unknown>>()
}));

vi.mock("../../backend/src/lib/firebaseAdmin.js", () => {
  const db = {
    collection: (collection: string) => ({
      doc: (id: string) => ({
        path: `${collection}/${id}`,
        get: async () => {
          let value: Record<string, unknown> | undefined;
          if (collection === "users") value = state.users.get(id);
          if (collection === "friend_requests") value = state.requests.get(id);
          if (collection === "friendships") value = undefined;
          return { exists: Boolean(value), data: () => value };
        },
        collection: (nested: string) => ({
          doc: (nestedId: string) => ({
            path: `${collection}/${id}/${nested}/${nestedId}`,
            get: async () => ({
              exists: Boolean(state.friendships.get(`${id}/${nestedId}`)),
              data: () => state.friendships.get(`${id}/${nestedId}`)
            })
          }),
          limit: () => ({
            get: async () => ({
              docs: [...state.friendships.entries()]
                .filter(([key]) => key.startsWith(`${id}/`))
                .map(([key, data]) => ({ id: key.split("/")[1], data: () => data }))
            })
          }),
          where: () => ({ where: () => ({ limit: () => ({ get: async () => ({ docs: [] }) }) }) })
        })
      }),
      where: () => ({ where: () => ({ limit: () => ({ get: async () => ({ docs: [] }) }) }) })
    }),
    runTransaction: async (callback: (transaction: unknown) => unknown) => {
      const writes: Array<{ operation: "set" | "update"; path: string; data: Record<string, unknown> }> = [];
      const transaction = {
        get: async (reference: { path: string }) => {
          if (reference.path.startsWith("friend_requests/")) {
            const id = reference.path.split("/")[1];
            const value = state.requests.get(id);
            return { exists: Boolean(value), data: () => value };
          }
          if (reference.path.startsWith("friendships/")) {
            const [, owner, , friendUid] = reference.path.split("/");
            const value = state.friendships.get(`${owner}/${friendUid}`);
            return { exists: Boolean(value), data: () => value };
          }
          return { exists: false, data: () => undefined };
        },
        set: (reference: { path: string }, data: Record<string, unknown>) => writes.push({ operation: "set", path: reference.path, data }),
        update: (reference: { path: string }, data: Record<string, unknown>) => writes.push({ operation: "update", path: reference.path, data })
      };
      await callback(transaction);
      writes.forEach((write) => {
        if (write.path.startsWith("friend_requests/")) {
          const id = write.path.split("/")[1];
          state.requests.set(id, { ...(state.requests.get(id) ?? {}), ...write.data });
        } else if (write.path.startsWith("friendships/")) {
          const [, owner, , friendUid] = write.path.split("/");
          state.friendships.set(`${owner}/${friendUid}`, write.data);
        }
      });
    }
  };
  return { db, FieldValue: { serverTimestamp: () => "SERVER_TIMESTAMP" } };
});

vi.mock("../../backend/src/middleware/auth.js", () => ({
  requireAuth: (req: Request & { user?: unknown }, res: Response, next: NextFunction) => {
    const token = (req.header("authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
    if (!token) { res.status(401).json({ error: "Missing bearer token" }); return; }
    (req as unknown as { user: { uid: string } }).user = { uid: token };
    next();
  }
}));

import friendsRouter from "../../backend/src/routes/friends.js";

const app = express();
app.use(express.json());
app.use("/api/friends", friendsRouter);

beforeEach(() => {
  state.users.clear();
  state.requests.clear();
  state.friendships.clear();
  state.users.set("user-a", { displayName: "Alya" });
  state.users.set("user-b", { displayName: "Bima" });
});

describe("friends backend", () => {
  it("rejects adding yourself", async () => {
    const response = await request(app)
      .post("/api/friends/requests")
      .set("Authorization", "Bearer user-a")
      .send({ friendUid: "user-a" });
    expect(response.status).toBe(400);
  });

  it("creates an idempotent pending request", async () => {
    const first = await request(app)
      .post("/api/friends/requests")
      .set("Authorization", "Bearer user-a")
      .send({ friendUid: "user-b" });
    const replay = await request(app)
      .post("/api/friends/requests")
      .set("Authorization", "Bearer user-a")
      .send({ friendUid: "user-b" });
    expect(first.status).toBe(200);
    expect(replay.status).toBe(200);
    expect(state.requests.size).toBe(1);
  });

  it("accepts a request and creates friendship both ways", async () => {
    await request(app)
      .post("/api/friends/requests")
      .set("Authorization", "Bearer user-a")
      .send({ friendUid: "user-b" });
    const response = await request(app)
      .post("/api/friends/requests/user-a_user-b/accept")
      .set("Authorization", "Bearer user-b")
      .send();
    expect(response.status).toBe(200);
    expect(state.friendships.get("user-a/user-b")).toBeDefined();
    expect(state.friendships.get("user-b/user-a")).toBeDefined();
  });
});
