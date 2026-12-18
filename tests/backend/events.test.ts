import express, { type NextFunction, type Request, type Response } from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ events: new Map<string, Record<string, unknown>>(), users: new Map<string, Record<string, unknown>>() }));

vi.mock("../../backend/src/lib/firebaseAdmin.js", () => {
  const db = {
    collection: (collection: string) => ({
      doc: (id?: string) => {
        const resolvedId = id ?? `event-${Math.random().toString(36).slice(2)}`;
        return {
          id: resolvedId,
          get: async () => {
            const value = collection === "events" ? state.events.get(resolvedId) : state.users.get(resolvedId);
            return { exists: Boolean(value), id: resolvedId, data: () => value };
          },
          set: async (data: Record<string, unknown>) => { if (collection === "events") state.events.set(resolvedId, data); },
          update: async (data: Record<string, unknown>) => { if (collection === "events") state.events.set(resolvedId, { ...(state.events.get(resolvedId) ?? {}), ...data }); }
        };
      },
      where: () => ({ orderBy: () => ({ limit: () => ({ get: async () => ({ docs: [...state.events.entries()].map(([id, data]) => ({ id, data: () => data })) }) }) }) }),
      orderBy: () => ({ limit: () => ({ get: async () => ({ docs: [...state.events.entries()].map(([id, data]) => ({ id, data: () => data })) }) }) })
    })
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
  state.events.set("event-1", { id: "event-1", title: "Music Night", isActive: true, startAt: "2026-12-20T10:00:00Z" });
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
});
