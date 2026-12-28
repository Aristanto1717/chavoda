import { Router, type Response } from "express";
import { db, FieldValue } from "../lib/firebaseAdmin.js";
import { requireAuth, type AuthedRequest } from "../middleware/auth.js";
import { z } from "zod";
import { createNotificationAdapter } from "../services/adapters/notificationAdapter.js";

const notificationsEnabled = process.env.FEATURE_NOTIFICATIONS_ENABLED?.toLowerCase() === "true";
const pushEnabled = process.env.FEATURE_PUSH_ENABLED?.toLowerCase() === "true";
const notificationAdapter = createNotificationAdapter(notificationsEnabled, pushEnabled);

const router = Router();

export async function notifyUser(
  uid: string,
  input: { title: string; body: string; data?: Record<string, unknown> }
): Promise<string> {
  const result = await notificationAdapter.send({ userId: uid, ...input });
  return result.notificationId;
}

const deviceTokenSchema = z.object({
  token: z.string().trim().min(20).max(4096),
  platform: z.enum(["web", "android", "ios"]).optional(),
  userAgent: z.string().trim().max(500).optional()
});

router.post("/device-token", requireAuth, async (req, res: Response) => {
  const parsed = deviceTokenSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid device token", details: parsed.error.flatten() });
    return;
  }
  const authedReq = req as AuthedRequest;
  await db.collection("device_tokens").doc(authedReq.user.uid).collection("tokens").doc(parsed.data.token).set({
    token: parsed.data.token,
    platform: parsed.data.platform ?? "web",
    userAgent: parsed.data.userAgent ?? null,
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp()
  }, { merge: true });
  res.json({ ok: true });
});

router.delete("/device-token", requireAuth, async (req, res: Response) => {
  const parsed = z.object({ token: z.string().trim().min(20).max(4096) }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid device token" });
    return;
  }
  const authedReq = req as AuthedRequest;
  await db.collection("device_tokens").doc(authedReq.user.uid).collection("tokens").doc(parsed.data.token).delete();
  res.json({ ok: true });
});

router.get("/", requireAuth, async (req, res: Response) => {
  const authedReq = req as AuthedRequest;
  try {
    const snapshot = await db.collection("notifications").doc(authedReq.user.uid).collection("items")
      .orderBy("createdAt", "desc")
      .limit(20)
      .get();
    res.json(snapshot.docs.map((document) => ({ id: document.id, ...document.data() })));
  } catch {
    res.status(500).json({ error: "Unable to retrieve notifications." });
  }
});

router.get("/unread-count", requireAuth, async (req, res: Response) => {
  const authedReq = req as AuthedRequest;
  try {
    const count = await db.collection("notifications").doc(authedReq.user.uid).collection("items")
      .where("read", "==", false)
      .count()
      .get();
    res.json({ count: count.data().count });
  } catch {
    res.status(500).json({ error: "Unable to retrieve unread notification count." });
  }
});

router.post("/read-all", requireAuth, async (req, res: Response) => {
  const authedReq = req as AuthedRequest;
  try {
    let marked = 0;
    while (true) {
      const snapshot = await db.collection("notifications").doc(authedReq.user.uid).collection("items")
        .where("read", "==", false)
        .limit(450)
        .get();
      if (snapshot.empty || snapshot.docs.length === 0) break;
      const batch = db.batch();
      snapshot.docs.forEach((document) => batch.update(document.ref, { read: true }));
      await batch.commit();
      marked += snapshot.docs.length;
      if (snapshot.docs.length < 450) break;
    }
    res.json({ ok: true, marked });
  } catch {
    res.status(500).json({ error: "Unable to mark notifications read." });
  }
});

router.post("/:id/read", requireAuth, async (req, res: Response) => {
  const authedReq = req as AuthedRequest;
  const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  await db.collection("notifications").doc(authedReq.user.uid).collection("items").doc(id).set({ read: true }, { merge: true });
  res.json({ ok: true, id });
});

export default router;
