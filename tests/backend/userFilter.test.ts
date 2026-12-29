import express, { type NextFunction, type Request, type Response } from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  users: new Map<string, Record<string, unknown>>(),
  queue: new Map<string, Record<string, unknown>>(),
  rooms: new Map<string, Record<string, unknown>>(),
  members: new Map<string, Record<string, unknown>>(),
  generatedId: 0
}));

vi.mock("../../backend/src/lib/firebaseAdmin.js", () => {
  const mapFor = (collection: string) => {
    if (collection === "users") return state.users;
    if (collection === "match_queue") return state.queue;
    if (collection === "voice_rooms") return state.rooms;
    return state.members;
  };
  const docRef = (collection: string, id: string, path = `${collection}/${id}`) => ({
    id,
    path,
    get: async () => {
      const value = collection === "members"
        ? state.members.get(id)
        : mapFor(collection).get(id);
      return { id, exists: Boolean(value), data: () => value };
    },
    set: async (data: Record<string, unknown>) => { mapFor(collection).set(id, data); },
    update: async (data: Record<string, unknown>) => {
      mapFor(collection).set(id, { ...(mapFor(collection).get(id) ?? {}), ...data });
    },
    delete: async () => { mapFor(collection).delete(id); },
    collection: (nested: string) => ({
      doc: (nestedId: string) => docRef("members", `${id}/${nestedId}`, `${path}/${nested}/${nestedId}`)
    })
  });

  const db = {
    collection: (collection: string) => {
      const conditions: Array<[string, string, unknown]> = [];
      const orders: Array<[string, "asc" | "desc"]> = [];
      let cursorId: string | null = null;
      let resultLimit = Number.MAX_SAFE_INTEGER;
      const query = {
        where: (field: string, operator: string, value: unknown) => {
          conditions.push([field, operator, value]);
          return query;
        },
        orderBy: (field: string, direction: "asc" | "desc" = "asc") => {
          orders.push([field, direction]);
          return query;
        },
        limit: (limit: number) => {
          resultLimit = limit;
          return query;
        },
        startAfter: (snapshot: { id: string }) => {
          cursorId = snapshot.id;
          return query;
        },
        get: async () => {
          const entries = [...mapFor(collection).entries()].filter(([, data]) => conditions.every(([field, operator, value]) => {
            if (operator === "==") return data[field] === value;
            const actual = data[field];
            if (operator === "<=") return typeof actual === "number" && actual <= Number(value);
            if (operator === ">=") return typeof actual === "number" && actual >= Number(value);
            return false;
          }));
          const valueOf = (data: Record<string, unknown>, field: string): number | string => {
            const value = data[field];
            if (value instanceof Date) return value.getTime();
            if (typeof value === "number") return value;
            if (typeof value === "string") return Date.parse(value) || value;
            return "";
          };
          entries.sort((left, right) => {
            for (const [field, direction] of orders) {
              const a = valueOf(left[1], field);
              const b = valueOf(right[1], field);
              const result = a < b ? -1 : a > b ? 1 : 0;
              if (result !== 0) return direction === "asc" ? result : -result;
            }
            return left[0].localeCompare(right[0]);
          });
          if (cursorId) {
            const position = entries.findIndex(([id]) => id === cursorId);
            if (position >= 0) entries.splice(0, position + 1);
          }
          const docs = entries.slice(0, resultLimit).map(([id, data]) => ({ id, data: () => data }));
          return { docs, size: docs.length };
        }
      };
      return {
        doc: (id?: string) => {
          const resolvedId = id ?? `generated-${++state.generatedId}`;
          return docRef(collection, resolvedId);
        },
        where: query.where,
        orderBy: query.orderBy,
        limit: query.limit,
        get: query.get
      };
    },
    runTransaction: async (callback: (transaction: unknown) => unknown) => {
      const writes: Array<{ operation: "set" | "update" | "delete"; path: string; data?: Record<string, unknown> }> = [];
      const transaction = {
        get: async (reference: { path: string }) => {
          const parts = reference.path.split("/");
          const nestedMember = parts.length === 4 && parts[2] === "members";
          const collection = nestedMember ? "members" : parts[0];
          const id = nestedMember ? `${parts[1]}/${parts[3]}` : parts[1];
          const value = mapFor(collection).get(id);
          return { id: parts[parts.length - 1], exists: Boolean(value), data: () => value };
        },
        set: (reference: { path: string }, data: Record<string, unknown>) => writes.push({ operation: "set", path: reference.path, data }),
        update: (reference: { path: string }, data: Record<string, unknown>) => writes.push({ operation: "update", path: reference.path, data }),
        delete: (reference: { path: string }) => writes.push({ operation: "delete", path: reference.path })
      };
      const result = await callback(transaction);
      for (const write of writes) {
        const parts = write.path.split("/");
        const nestedMember = parts.length === 4 && parts[2] === "members";
        const collection = nestedMember ? "members" : parts[0];
        const id = nestedMember ? `${parts[1]}/${parts[3]}` : parts[1];
        const target = mapFor(collection);
        if (write.operation === "delete") target.delete(id);
        else if (write.operation === "update") target.set(id, { ...(target.get(id) ?? {}), ...write.data });
        else target.set(id, write.data ?? {});
      }
      return result;
    }
  };

  return { db, FieldValue: { serverTimestamp: () => new Date() } };
});

vi.mock("../../backend/src/middleware/auth.js", () => ({
  requireAuth: (req: Request & { user?: unknown }, res: Response, next: NextFunction) => {
    const token = (req.header("authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
    if (!token) {
      res.status(401).json({ error: "Missing bearer token" });
      return;
    }
    (req as unknown as { user: { uid: string } }).user = { uid: token };
    next();
  }
}));

import userProfileRouter from "../../backend/src/routes/userProfile.js";
import userDiscoveryRouter from "../../backend/src/routes/userDiscovery.js";
import matchRouter from "../../backend/src/routes/match.js";

const app = express();
app.use(express.json());
app.use("/api/user", userProfileRouter);
app.use("/api/users", userDiscoveryRouter);
app.use("/api/match", matchRouter);

beforeEach(() => {
  state.users.clear();
  state.queue.clear();
  state.rooms.clear();
  state.members.clear();
  state.generatedId = 0;
  state.users.set("viewer", { uid: "viewer", email: "private@example.test", displayName: "Viewer", isDiscoverable: true });
});

describe("user profile and discovery filters", () => {
  it("validates and stores profile gender, birth year, and age preferences", async () => {
    const invalidGender = await request(app).patch("/api/user/me").set("Authorization", "Bearer viewer").send({ gender: "unknown" });
    const invalidBirthYear = await request(app).patch("/api/user/me").set("Authorization", "Bearer viewer").send({ birthYear: new Date().getFullYear() + 1 });
    const invalidAgeRange = await request(app).patch("/api/user/me").set("Authorization", "Bearer viewer").send({ ageRangePreference: { min: 35, max: 20 } });
    expect(invalidGender.status).toBe(400);
    expect(invalidBirthYear.status).toBe(400);
    expect(invalidAgeRange.status).toBe(400);

    const updated = await request(app).patch("/api/user/me").set("Authorization", "Bearer viewer").send({
      gender: "female",
      birthYear: 1998,
      ageRangePreference: { min: 20, max: 35 },
      genderPreference: "male",
      bio: "Suka musik",
      statusMessage: "😊 Lagi santai",
      interests: ["Musik", "Humoris"],
      isDiscoverable: false
    });
    expect(updated.status).toBe(200);
    expect(updated.body).toMatchObject({
      uid: "viewer",
      gender: "female",
      birthYear: 1998,
      ageRangePreference: { min: 20, max: 35 },
      genderPreference: "male",
      statusMessage: "😊 Lagi santai",
      interests: ["Musik", "Humoris"],
      isDiscoverable: false
    });
    expect(updated.body).not.toHaveProperty("email");
  });

  it("validates status and interest limits", async () => {
    const invalidStatus = await request(app)
      .patch("/api/user/me")
      .set("Authorization", "Bearer viewer")
      .send({ statusMessage: "x".repeat(81) });
    const invalidInterest = await request(app)
      .patch("/api/user/me")
      .set("Authorization", "Bearer viewer")
      .send({ interests: ["x".repeat(25)] });
    const tooManyInterests = await request(app)
      .patch("/api/user/me")
      .set("Authorization", "Bearer viewer")
      .send({ interests: Array.from({ length: 13 }, (_, index) => `Minat${index}`) });
    expect([invalidStatus.status, invalidInterest.status, tooManyInterests.status]).toEqual([400, 400, 400]);
  });

  it("filters discover results by gender and age without exposing email", async () => {
    const currentYear = new Date().getFullYear();
    state.users.set("male-25", { displayName: "Raka", email: "raka@example.test", gender: "male", birthYear: currentYear - 25, isDiscoverable: true, createdAt: new Date(3) });
    state.users.set("male-35", { displayName: "Bima", gender: "male", birthYear: currentYear - 35, isDiscoverable: true, createdAt: new Date(2) });
    state.users.set("female-25", { displayName: "Alya", gender: "female", birthYear: currentYear - 25, isDiscoverable: true, createdAt: new Date(1) });
    state.users.set("hidden-25", { displayName: "Hidden", gender: "male", birthYear: currentYear - 25, isDiscoverable: false });

    const response = await request(app).get("/api/users/discover?gender=male&minAge=20&maxAge=30").set("Authorization", "Bearer viewer");
    expect(response.status).toBe(200);
    expect(response.body.users).toEqual([expect.objectContaining({ uid: "male-25", displayName: "Raka", gender: "male", age: 25 })]);
    expect(response.body.users[0]).not.toHaveProperty("email");
  });

  it("returns only safe public profile fields and hides non-discoverable users", async () => {
    const currentYear = new Date().getFullYear();
    state.users.set("public-user", {
      displayName: "Raka",
      photoURL: "https://example.test/avatar.png",
      bio: "Suka musik",
      gender: "male",
      birthYear: currentYear - 25,
      ageRangePreference: { min: 20, max: 35 },
      genderPreference: "female",
      email: "private@example.test",
      isDiscoverable: true
    });
    state.users.set("hidden-user", { displayName: "Hidden", isDiscoverable: false, email: "private@example.test" });

    const profile = await request(app)
      .get("/api/user/public-user/public")
      .set("Authorization", "Bearer viewer");
    const hidden = await request(app)
      .get("/api/user/hidden-user/public")
      .set("Authorization", "Bearer viewer");

    expect(profile.status).toBe(200);
    expect(profile.body).toMatchObject({ uid: "public-user", displayName: "Raka", gender: "male", age: 25, bio: "Suka musik" });
    expect(profile.body).not.toHaveProperty("email");
    expect(profile.body).not.toHaveProperty("birthYear");
    expect(profile.body).not.toHaveProperty("genderPreference");
    expect(hidden.status).toBe(404);
  });

  it("pairs only candidates matching both users' gender and age preferences", async () => {
    const year = new Date().getFullYear();
    state.users.set("current", { gender: "male", birthYear: year - 30, displayName: "Current" });
    state.users.set("candidate-age", { gender: "female", birthYear: year - 35, displayName: "Age mismatch" });
    state.users.set("candidate-gender", { gender: "female", birthYear: year - 30, displayName: "Gender mismatch" });
    state.users.set("candidate-match", { gender: "female", birthYear: year - 25, displayName: "Matched" });
    state.queue.set("candidate-age", {
      status: "waiting", joinedAt: new Date(1), gender: "female", birthYear: year - 35,
      genderPreference: "male", ageRange: { min: 20, max: 29 }
    });
    state.queue.set("candidate-gender", {
      status: "waiting", joinedAt: new Date(2), gender: "female", birthYear: year - 30,
      genderPreference: "female", ageRange: { min: 20, max: 40 }
    });
    state.queue.set("candidate-match", {
      status: "waiting", joinedAt: new Date(3), gender: "female", birthYear: year - 25,
      genderPreference: "male", ageRange: { min: 25, max: 35 }
    });

    const response = await request(app).post("/api/match/join").set("Authorization", "Bearer current").send({
      genderPreference: "female",
      ageRange: { min: 20, max: 40 }
    });
    expect(response.status).toBe(200);
    expect(response.body.status).toBe("matched");
    expect(state.queue.get("candidate-match")?.status).toBe("matched");
    expect(state.queue.get("candidate-age")?.status).toBe("waiting");
    expect(state.queue.get("candidate-gender")?.status).toBe("waiting");
    expect(state.queue.get("current")).toMatchObject({
      genderPreference: "female",
      ageRange: { min: 20, max: 40 },
      gender: "male"
    });
  });
});
