import { db, FieldValue } from "../../lib/firebaseAdmin.js";
import { AdapterDisabledError } from "./piAdapter.js";

export interface NotificationItem {
  id: string;
  userId: string;
  title: string;
  body: string;
  data: Record<string, unknown> | null;
  read: boolean;
  createdAt: unknown;
}

export interface NotificationAdapter {
  send(input: { userId: string; title: string; body: string; data?: Record<string, unknown> }): Promise<{ notificationId: string }>;
  markRead(userId: string, notificationId: string): Promise<void>;
  list(userId: string, limit?: number): Promise<NotificationItem[]>;
}

export function createNotificationAdapter(enabled: boolean): NotificationAdapter {
  const collection = (userId: string) => db.collection("notifications").doc(userId).collection("items");

  return {
    async send(input): Promise<{ notificationId: string }> {
      const reference = collection(input.userId).doc();
      await reference.set({
        id: reference.id,
        userId: input.userId,
        title: input.title,
        body: input.body,
        data: input.data ?? null,
        read: false,
        createdAt: FieldValue.serverTimestamp()
      });
      return { notificationId: reference.id };
    },
    async markRead(userId, notificationId): Promise<void> {
      await collection(userId).doc(notificationId).set({ read: true }, { merge: true });
    },
    async list(userId, limit = 20): Promise<NotificationItem[]> {
      const snapshot = await collection(userId).orderBy("createdAt", "desc").limit(Math.min(limit, 100)).get();
      return snapshot.docs.map((document) => {
        const data = document.data();
        return {
          id: document.id,
          userId: typeof data.userId === "string" ? data.userId : userId,
          title: typeof data.title === "string" ? data.title : "",
          body: typeof data.body === "string" ? data.body : "",
          data: data.data && typeof data.data === "object" ? data.data as Record<string, unknown> : null,
          read: data.read === true,
          createdAt: data.createdAt
        };
      });
    }
  };
}
