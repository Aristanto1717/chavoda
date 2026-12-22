import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  ledger: [] as Array<Record<string, unknown>>,
  users: new Map<string, Record<string, unknown>>()
}));

vi.mock("../../backend/src/lib/firebaseAdmin.js", () => {
  const db = {
    collection: (name: string) => {
      if (name === "users") {
        return { doc: (uid: string) => ({
          id: uid,
          path: `users/${uid}`,
          get: async () => {
            const data = state.users.get(uid);
            return { id: uid, exists: Boolean(data), data: () => data };
          }
        }) };
      }
      let conditions: Array<[string, unknown]> = [];
      const query = {
        where: (field: string, _operator: string, value: unknown) => {
          conditions.push([field, value]);
          return query;
        },
        get: async () => {
          let docs = state.ledger.filter((entry) => {
            return conditions.every(([field, value]) => {
              if (field === "createdAt") {
                const created = (entry.createdAt as Date).getTime();
                return created >= (value as Date).getTime();
              }
              return entry[field] === value;
            });
          });
          return { docs: docs.map((data, index) => ({ id: `ledger-${index}`, data: () => data })) };
        }
      };
      return query;
    },
    getAll: async (...refs: Array<{ id: string }>) => refs.map((ref) => {
      const data = state.users.get(ref.id);
      return { id: ref.id, exists: Boolean(data), data: () => data };
    })
  };

  return { db };
});

import { getLeaderboard, getMyLeaderboardRank, leaderboardStartDate } from "../../backend/src/services/leaderboardService.js";

beforeEach(() => {
  state.ledger = [];
  state.users.clear();
  state.users.set("user-a", { displayName: "Alya", photoURL: "a.jpg" });
  state.users.set("user-b", { displayName: "Bima", photoURL: "b.jpg" });
  state.users.set("user-c", { displayName: "Citra", photoURL: "" });
});

describe("leaderboard service", () => {
  it("aggregates reward credit amounts for three users", async () => {
    const now = new Date();
    state.ledger = [
      { userId: "user-a", type: "reward", direction: "credit", amount: 5, createdAt: now },
      { userId: "user-a", type: "reward", direction: "credit", amount: 10, createdAt: now },
      { userId: "user-b", type: "reward", direction: "credit", amount: 15, createdAt: now },
      { userId: "user-c", type: "reward", direction: "credit", amount: 7, createdAt: now }
    ];

    const entries = await getLeaderboard({ period: "weekly", limit: 20 });
    expect(entries.map((entry) => [entry.uid, entry.score])).toEqual([
      ["user-a", 15],
      ["user-b", 15],
      ["user-c", 7]
    ]);
  });

  it("weekly monthly and yearly start dates differ by UTC period", () => {
    const now = new Date("2026-06-18T12:00:00.000Z");
    expect(leaderboardStartDate("weekly", now).toISOString()).toBe("2026-06-11T12:00:00.000Z");
    expect(leaderboardStartDate("monthly", now).toISOString()).toBe("2026-06-01T00:00:00.000Z");
    expect(leaderboardStartDate("yearly", now).toISOString()).toBe("2026-01-01T00:00:00.000Z");
  });

  it("filters periods, honors limit, and excludes non-positive users", async () => {
    const old = new Date("2025-01-01T00:00:00.000Z");
    const now = new Date();
    state.ledger = [
      { userId: "user-a", type: "reward", direction: "credit", amount: 20, createdAt: now },
      { userId: "user-b", type: "reward", direction: "credit", amount: 30, createdAt: old },
      { userId: "user-c", type: "reward", direction: "credit", amount: 0, createdAt: now }
    ];

    const entries = await getLeaderboard({ period: "weekly", limit: 1 });
    expect(entries).toHaveLength(1);
    expect(entries[0].uid).toBe("user-a");
  });

  it("earlier last ledger time wins a score tie", async () => {
    const now = new Date();
    state.ledger = [
      { userId: "user-a", type: "reward", direction: "credit", amount: 10, createdAt: new Date(now.getTime() - 5000) },
      { userId: "user-b", type: "reward", direction: "credit", amount: 10, createdAt: now }
    ];

    const entries = await getLeaderboard({ period: "monthly", limit: 20 });
    expect(entries[0].uid).toBe("user-a");
  });

  it("a user with no reward credit is absent", async () => {
    state.ledger = [{ userId: "user-a", type: "gift_credit", direction: "credit", amount: 500, createdAt: new Date() }];
    const entries = await getLeaderboard({ period: "yearly", limit: 20 });
    expect(entries).toEqual([]);
  });

  it("returns the exact profile rank even when the user is outside the top 100", async () => {
    const now = new Date();
    state.ledger = Array.from({ length: 101 }, (_, index) => ({
      userId: `user-${String(index).padStart(3, "0")}`,
      type: "reward",
      direction: "credit",
      amount: 1,
      createdAt: new Date(now.getTime() + index)
    }));
    state.users.set("user-100", { displayName: "Rank 101", photoURL: "" });

    const rank = await getMyLeaderboardRank({ period: "weekly", uid: "user-100" });
    expect(rank).toMatchObject({ rank: 101, uid: "user-100", displayName: "Rank 101", score: 1 });
  });
});
