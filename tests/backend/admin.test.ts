import express, { type NextFunction, type Request, type Response } from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  users: new Map<string, Record<string, unknown>>(),
  audits: new Map<string, Record<string, unknown>>()
}));

vi.mock("../../backend/src/lib/firebaseAdmin.js", () => {
  const db = {
    collection: (collection: string) => ({
      doc: (id: string) => ({
        get: async () => {
          const value = collection === "users" ? state.users.get(id) : state.audits.get(id);
          return { exists: Boolean(value), data: () => value };
        },
        update: async (data: Record<string, unknown>) => {
          if (collection === "users") state.users.set(id, { ...state.users.get(id), ...data });
        }
      }),
      orderBy: () => ({
        limit: () => ({
          get: async () => {
            const source = collection === "users" ? state.users : state.audits;
            return { docs: [...source.entries()].map(([id, data]) => ({ id, data: () => data })) };
          }
        })
      }),
      where: () => ({
        orderBy: () => ({
          limit: () => ({
            get: async () => ({ docs: [] })
          })
        })
      })
    })
  };
  return { db, FieldValue: { serverTimestamp: () => "SERVER_TIMESTAMP" } };
});

vi.mock("../../backend/src/middleware/auth.js", () => ({
  requireAdmin: (req: Request & { user?: unknown }, res: Response, next: NextFunction) => {
    const token = (req.header("authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
    if (!token) { res.status(401).json({ error: "Missing bearer token" }); return; }
    if (token !== "admin-token") { res.status(403).json({ error: "Admin role required" }); return; }
    (req as unknown as { user: { uid: string } }).user = { uid: "admin-1" };
    next();
  }
}));

vi.mock("../../backend/src/services/metricsService.js", () => ({
  getMetricsSummary: vi.fn(async () => ({ requestTotal: 10, errors5xx: 0 }))
}));

vi.mock("../../backend/src/services/auditService.js", () => ({
  writeAuditLog: vi.fn(async () => "audit-1")
}));

import adminRouter from "../../backend/src/routes/admin.js";

const app = express();
app.use(express.json());
app.use("/api/admin", adminRouter);

beforeEach(() => {
  state.users.clear();
  state.audits.clear();
  state.users.set("admin-1", { displayName: "Admin", role: "admin" });
  state.users.set("user-1", { displayName: "Alya", role: "user" });
});

describe("admin panel backend", () => {
  it("rejects non-admin access", async () => {
    const response = await request(app).get("/api/admin/users").set("Authorization", "Bearer user-token");
    expect(response.status).toBe(403);
  });

  it("lists users and metrics for admin", async () => {
    const users = await request(app).get("/api/admin/users").set("Authorization", "Bearer admin-token");
    const metrics = await request(app).get("/api/admin/metrics").set("Authorization", "Bearer admin-token");
    expect(users.status).toBe(200);
    expect(users.body.items).toHaveLength(2);
    expect(users.body.nextCursor).toBeNull();
    expect(metrics.status).toBe(200);
    expect(metrics.body.requestTotal).toBe(10);
  });

  it("changes another user's role and blocks self role change", async () => {
    const changed = await request(app)
      .patch("/api/admin/users/user-1/role")
      .set("Authorization", "Bearer admin-token")
      .send({ role: "admin" });
    const self = await request(app)
      .patch("/api/admin/users/admin-1/role")
      .set("Authorization", "Bearer admin-token")
      .send({ role: "user" });

    expect(changed.status).toBe(200);
    expect(state.users.get("user-1")?.role).toBe("admin");
    expect(self.status).toBe(409);
  });
});
