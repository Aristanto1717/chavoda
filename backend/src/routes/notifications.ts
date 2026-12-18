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

router.post("/read-all", requireAuth, async (req, res: Response) => {
  const authedReq = req as AuthedRequest;
  try {
    const snapshot = await db.collection("notifications").doc(authedReq.user.uid).collection("items").get();
    const batch = db.batch();
    snapshot.docs.forEach((document) => batch.update(document.ref, { read: true }));
    await batch.commit();
    res.json({ ok: true });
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
