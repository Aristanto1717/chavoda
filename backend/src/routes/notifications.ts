import { Router, type Response } from "express";
import { db, FieldValue } from "../lib/firebaseAdmin.js";
import { requireAuth, type AuthedRequest } from "../middleware/auth.js";

const router = Router();

export async function notifyUser(
  uid: string,
  input: { title: string; body: string; data?: Record<string, unknown> }
): Promise<string> {
  const reference = db.collection("notifications").doc(uid).collection("items").doc();
  await reference.set({
    id: reference.id,
    userId: uid,
    title: input.title,
    body: input.body,
    data: input.data ?? null,
    read: false,
    createdAt: FieldValue.serverTimestamp()
  });
  return reference.id;
}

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
