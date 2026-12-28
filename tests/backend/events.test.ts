import express, { type NextFunction, type Request, type Response } from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  events: new Map<string, Record<string, unknown>>(),
  users: new Map<string, Record<string, unknown>>(),
  participants: new Map<string, Record<string, unknown>>()
}));

vi.mock("../../backend/src/lib/firebaseAdmin.js", () => {
  const db = {
    collection: (collection: string) => ({
      doc: (id?: string) => {
        const resolvedId = id ?? `event-${Math.random().toString(36).slice(2)}`;
        return {
          id: resolvedId,
          path: `${collection}/${resolvedId}`,
          get: async () => {
            const value = collection === "events" ? state.events.get(resolvedId) : state.users.get(resolvedId);
            return { exists: Boolean(value), id: resolvedId, data: () => value };
          },
          collection: (nested: string) => ({
            doc: (nestedId: string) => ({
              path: `${collection}/${resolvedId}/${nested}/${nestedId}`,
              get: async () => {
                const value = state.participants.get(`${resolvedId}/${nestedId}`);
                return { exists: Boolean(value), data: () => value };
              },
              set: async (data: Record<string, unknown>, options?: { merge?: boolean }) => {
                if (options?.merge) state.participants.set(`${resolvedId}/${nestedId}`, { ...(state.participants.get(`${resolvedId}/${nestedId}`) ?? {}), ...data });
                else state.participants.set(`${resolvedId}/${nestedId}`, data);
              }
            }),
            count: () => ({
              get: async () => ({
                data: () => ({ count: [...state.participants.keys()].filter((key) => key.startsWith(`${resolvedId}/`)).length })
              })
            }),
            limit: () => ({
              get: async () => ({
                size: [...state.participants.keys()].filter((key) => key.startsWith(`${resolvedId}/`)).length,
                docs: [...state.participants.entries()].filter(([key]) => key.startsWith(`${resolvedId}/`)).map(([key, data]) => ({ id: key.split("/")[1], data: () => data }))
              })
            }),
            orderBy: () => ({
              startAfter: () => ({ limit: (limit: number) => ({ get: async () => ({ docs: [...state.participants.entries()].filter(([key]) => key.startsWith(`${resolvedId}/`)).slice(0, limit).map(([key, data]) => ({ id: key.split("/")[1], data: () => data })) }) }) }),
              limit: (limit: number) => ({ get: async () => ({ docs: [...state.participants.entries()].filter(([key]) => key.startsWith(`${resolvedId}/`)).slice(0, limit).map(([key, data]) => ({ id: key.split("/")[1], data: () => data })) }) })
            })
          }),
          set: async (data: Record<string, unknown>) => { if (collection === "events") state.events.set(resolvedId, data); },
          update: async (data: Record<string, unknown>) => { if (collection === "events") state.events.set(resolvedId, { ...(state.events.get(resolvedId) ?? {}), ...data }); },
          delete: async () => { if (collection === "events") state.events.delete(resolvedId); }
        };
      },
      where: () => ({ orderBy: () => ({ limit: () => ({ get: async () => ({ docs: [...state.events.entries()].map(([id, data]) => ({ id, data: () => data })) }) }) }) }),
      orderBy: () => ({ limit: () => ({ get: async () => ({ docs: [...state.events.entries()].map(([id, data]) => ({ id, data: () => data })) }) }) })
    }),
    runTransaction: async (callback: (transaction: unknown) => unknown) => {
      const writes: Array<{ operation: "set" | "delete"; path: string; data?: Record<string, unknown> }> = [];
      const transaction = {
        get: async (reference: { path: string }) => {
          const [collection, eventId, nested, uid] = reference.path.split("/");
          if (collection === "events") {
            const value = state.events.get(eventId);
            return { exists: Boolean(value), data: () => value };
          }
          if (collection === "event_participants" && nested === "users") {
            const value = state.participants.get(`${eventId}/${uid}`);
            return { exists: Boolean(value), data: () => value };
          }
          return { exists: false, data: () => undefined };
        },
        set: (reference: { path: string }, data: Record<string, unknown>) => writes.push({ operation: "set", path: reference.path, data }),
        update: (reference: { path: string }, data: Record<string, unknown>) => {
          if (reference.path.startsWith("events/")) {
            const eventId = reference.path.split("/")[1];
            state.events.set(eventId, { ...(state.events.get(eventId) ?? {}), ...data });
          }
        },
        delete: (reference: { path: string }) => writes.push({ operation: "delete", path: reference.path })
      };
      await callback(transaction);
      writes.forEach((write) => {
        const [, eventId, , uid] = write.path.split("/");
        if (write.operation === "delete") state.participants.delete(`${eventId}/${uid}`);
        else if (write.data) state.participants.set(`${eventId}/${uid}`, write.data);
      });
    }
  };
  return { db, FieldValue: { serverTimestamp: () => "SERVER_TIMESTAMP" } };
});

vi.mock("../../backend/src/middleware/auth.js", () => ({
  requireAuth: (req: Request & { user?: unknown }, res: Response, next: NextFunction) => {
    const token = (req.header("authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
    if (!token) { res.status(401).json({ error: "Missing bearer token" }); return; }
    (req as unknown as { user: { uid: string } }).user = { uid: token === "admin-token" ? "admin-1" : "user-1" };
    next();
  },
  requireAdmin: (req: Request & { user?: unknown }, res: Response, next: NextFunction) => {
    const token = (req.header("authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
    if (!token) { res.status(401).json({ error: "Missing bearer token" }); return; }
    if (token !== "admin-token") { res.status(403).json({ error: "Admin role required" }); return; }
    (req as unknown as { user: { uid: string } }).user = { uid: "admin-1" };
    next();
  }
}));

import eventsRouter from "../../backend/src/routes/events.js";

const app = express();
app.use(express.json());
app.use("/api/events", eventsRouter);

beforeEach(() => {
  state.events.clear();
  state.users.clear();
  state.participants.clear();
  state.events.set("event-1", { id: "event-1", title: "Music Night", isActive: true, startAt: "2026-12-20T10:00:00Z", endAt: "2026-12-20T12:00:00Z" });
});

describe("events backend", () => {
  it("lists active events", async () => {
    const response = await request(app).get("/api/events").set("Authorization", "Bearer user-token");
    expect(response.status).toBe(200);
    expect(response.body).toHaveLength(1);
  });

  it("allows admin to create event", async () => {
    const response = await request(app).post("/api/events").set("Authorization", "Bearer admin-token").send({ title: "Gaming Night", description: "Main bersama", startAt: "2026-12-20T10:00:00Z", endAt: "2026-12-20T12:00:00Z", bannerEmoji: "🎮", isActive: true });
    expect(response.status).toBe(200);
  });

  it("rejects non-admin event creation with 403", async () => {
    const response = await request(app).post("/api/events").set("Authorization", "Bearer user-token").send({ title: "Test", description: "Test", startAt: "2026-12-20T10:00:00Z", endAt: "2026-12-20T12:00:00Z", bannerEmoji: "🎉" });
    expect(response.status).toBe(403);
  });

  it("rejects an admin event update with an inverted date range", async () => {
    const response = await request(app).patch("/api/events/event-1").set("Authorization", "Bearer admin-token").send({
      title: "Music Night Updated",
      startAt: "2026-12-20T14:00:00Z",
      endAt: "2026-12-20T10:00:00Z"
    });

    expect(response.status).toBe(400);
  });

  it("allows admin to disable, enable, list, and delete events", async () => {
    const disabled = await request(app).patch("/api/events/event-1").set("Authorization", "Bearer admin-token").send({ isActive: false });
    expect(disabled.status).toBe(200);
    expect(state.events.get("event-1")?.isActive).toBe(false);

    const list = await request(app).get("/api/events/admin/list").set("Authorization", "Bearer admin-token");
    expect(list.status).toBe(200);
    expect(list.body.items).toHaveLength(1);

    const deleted = await request(app).delete("/api/events/event-1").set("Authorization", "Bearer admin-token");
    expect(deleted.status).toBe(200);
    expect(state.events.has("event-1")).toBe(false);
  });

  it("joins an event idempotently and lists participants", async () => {
    const first = await request(app).post("/api/events/event-1/join").set("Authorization", "Bearer user-token").send();
    const replay = await request(app).post("/api/events/event-1/join").set("Authorization", "Bearer user-token").send();
    const participants = await request(app).get("/api/events/event-1/participants").set("Authorization", "Bearer user-token");

    expect(first.status).toBe(200);
    expect(replay.status).toBe(200);
    expect(state.participants.size).toBe(1);
    expect(participants.status).toBe(200);
    expect(participants.body.count).toBe(1);
    expect(participants.body.joined).toBe(true);
  });

  it("allows a participant to leave an event", async () => {
    await request(app).post("/api/events/event-1/join").set("Authorization", "Bearer user-token").send();
    const left = await request(app).post("/api/events/event-1/leave").set("Authorization", "Bearer user-token").send();
    expect(left.status).toBe(200);
    expect(left.body).toMatchObject({ ok: true, joined: false });
    expect(state.participants.size).toBe(0);
  });

  it("reports not joined for a user absent from the participant list", async () => {
    const response = await request(app).get("/api/events/event-1/participants").set("Authorization", "Bearer user-token");
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ count: 0, joined: false, participants: [] });
  });

  it("rejects join when event capacity is reached", async () => {
    state.events.set("event-1", {
      id: "event-1",
      title: "Limited Event",
      isActive: true,
      capacity: 1,
      participantCount: 1,
      startAt: "2026-12-20T10:00:00Z",
      endAt: "2026-12-20T12:00:00Z"
    });
    const response = await request(app).post("/api/events/event-1/join").set("Authorization", "Bearer user-token").send();
    expect(response.status).toBe(409);
    expect(state.participants.size).toBe(0);
  });

  it("allows joined participant to check in and exposes checked-in state", async () => {
    const now = Date.now();
    state.events.set("event-1", {
      id: "event-1",
      title: "Live Event",
      isActive: true,
      startAt: new Date(now - 60_000).toISOString(),
      endAt: new Date(now + 60 * 60_000).toISOString()
    });
    await request(app).post("/api/events/event-1/join").set("Authorization", "Bearer user-token").send();
    const checkIn = await request(app).post("/api/events/event-1/check-in").set("Authorization", "Bearer user-token").send();
    const participants = await request(app).get("/api/events/event-1/participants").set("Authorization", "Bearer user-token");

    expect(checkIn.status).toBe(200);
    expect(checkIn.body).toMatchObject({ ok: true, checkedIn: true });
    expect(participants.body.checkedIn).toBe(true);
  });

  it("rejects check-in before an event window and for non-participants", async () => {
    state.events.set("event-1", {
      id: "event-1",
      title: "Future Event",
      isActive: true,
      startAt: new Date(Date.now() + 60 * 60_000).toISOString(),
      endAt: new Date(Date.now() + 2 * 60 * 60_000).toISOString()
    });
    const outsider = await request(app).post("/api/events/event-1/check-in").set("Authorization", "Bearer user-token").send();
    expect(outsider.status).toBe(409);

    await request(app).post("/api/events/event-1/join").set("Authorization", "Bearer user-token").send();
    const tooEarly = await request(app).post("/api/events/event-1/check-in").set("Authorization", "Bearer user-token").send();
    expect(tooEarly.status).toBe(409);
  });

  it("rejects joining an inactive event", async () => {
    state.events.set("event-1", { id: "event-1", isActive: false });
    const response = await request(app).post("/api/events/event-1/join").set("Authorization", "Bearer user-token").send();
    expect(response.status).toBe(409);
    expect(state.participants.size).toBe(0);
  });
});
