import express from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  tokens: new Map<string, Record<string, unknown>>(),
  verifiedTokens: [] as string[]
}));

vi.mock("../../backend/src/lib/firebaseAdmin.js", () => ({
  auth: {
    verifyIdToken: async (token: string) => {
      state.verifiedTokens.push(token);
      if (token === "firebase-id-token-user-a") return { uid: "uid-a" };
      if (token === "firebase-id-token-user-b") return { uid: "uid-b" };
      throw new Error("Invalid test token");
    }
  },
  db: {
    collection: (collection: string) => ({
      doc: (uid: string) => ({
        collection: (nestedCollection: string) => ({
          doc: (token: string) => ({
            set: async (data: Record<string, unknown>) => {
              state.tokens.set(`${collection}/${uid}/${nestedCollection}/${token}`, data);
            },
            delete: async () => {
              state.tokens.delete(`${collection}/${uid}/${nestedCollection}/${token}`);
            }
          })
        })
      })
    })
  },
  FieldValue: { serverTimestamp: () => "SERVER_TIMESTAMP" }
}));

vi.mock("../../backend/src/services/adapters/notificationAdapter.js", () => ({
  createNotificationAdapter: () => ({
    send: async () => ({ notificationId: "test-notification" }),
    markRead: async () => undefined,
    list: async () => []
  })
}));

import notificationsRouter from "../../backend/src/routes/notifications.js";

const app = express();
app.use(express.json());
app.use("/api/notifications", notificationsRouter);

beforeEach(() => {
  state.tokens.clear();
  state.verifiedTokens.length = 0;
});

describe("notification device tokens", () => {
  it.each(["android", "ios", "web"] as const)("registers a %s token for the authenticated Firebase UID", async (platform) => {
    const token = `fcm-registration-token-${platform}-1234567890`;
    const response = await request(app)
      .post("/api/notifications/device-token")
      .set("Authorization", "Bearer firebase-id-token-user-a")
      .send({ token, platform });

    expect(response.status).toBe(200);
    expect(state.verifiedTokens).toEqual(["firebase-id-token-user-a"]);
    expect(state.tokens.get(`device_tokens/uid-a/tokens/${token}`)).toMatchObject({ token, platform });
  });

  it("rejects registration without Firebase bearer authentication", async () => {
    const response = await request(app)
      .post("/api/notifications/device-token")
      .send({ token: "fcm-registration-token-1234567890", platform: "android" });

    expect(response.status).toBe(401);
    expect(state.tokens.size).toBe(0);
  });

  it("unregisters only the token under the authenticated user's UID", async () => {
    const token = "fcm-registration-token-1234567890";
    await request(app)
      .post("/api/notifications/device-token")
      .set("Authorization", "Bearer firebase-id-token-user-a")
      .send({ token, platform: "ios" });

    const otherUserDelete = await request(app)
      .delete("/api/notifications/device-token")
      .set("Authorization", "Bearer firebase-id-token-user-b")
      .send({ token });
    expect(otherUserDelete.status).toBe(200);
    expect(state.tokens.has(`device_tokens/uid-a/tokens/${token}`)).toBe(true);

    const ownerDelete = await request(app)
      .delete("/api/notifications/device-token")
      .set("Authorization", "Bearer firebase-id-token-user-a")
      .send({ token });
    expect(ownerDelete.status).toBe(200);
    expect(state.tokens.has(`device_tokens/uid-a/tokens/${token}`)).toBe(false);
  });
});
