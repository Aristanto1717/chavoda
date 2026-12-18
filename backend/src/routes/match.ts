import { Router, type Response } from "express";
import { db, FieldValue } from "../lib/firebaseAdmin.js";
import { requireAuth, type AuthedRequest } from "../middleware/auth.js";

const router = Router();

router.post("/join", requireAuth, async (req, res: Response) => {
  const authedReq = req as AuthedRequest;
  try {
    const waiting = await db.collection("match_queue")
      .where("status", "==", "waiting")
      .orderBy("joinedAt", "asc")
      .limit(1)
      .get();

    const partner = waiting.docs.find((document) => document.id !== authedReq.user.uid);
    if (!partner) {
      const userSnapshot = await db.collection("users").doc(authedReq.user.uid).get();
      await db.collection("match_queue").doc(authedReq.user.uid).set({
        uid: authedReq.user.uid,
        displayName: typeof userSnapshot.data()?.displayName === "string"
          ? userSnapshot.data()?.displayName as string
          : "PiTalk User",
        joinedAt: FieldValue.serverTimestamp(),
        status: "waiting"
      });
      res.json({ status: "waiting" });
      return;
    }

    const now = FieldValue.serverTimestamp();
    const userSnapshot = await db.collection("users").doc(authedReq.user.uid).get();
    const displayName = typeof userSnapshot.data()?.displayName === "string"
      ? userSnapshot.data()?.displayName as string
      : "PiTalk User";
    const roomRef = db.collection("voice_rooms").doc();

    await db.runTransaction(async (transaction) => {
      const room = {
        id: roomRef.id,
        name: "Random Match",
        topic: "Voice match acak",
        category: "random",
        hostId: authedReq.user.uid,
        hostName: displayName,
        listenerCount: 2,
        isLive: true,
        createdAt: now,
        updatedAt: now
      };
      transaction.set(roomRef, room);
      transaction.update(db.collection("match_queue").doc(partner.id), {
        status: "matched",
        roomId: roomRef.id
      });
      transaction.set(db.collection("match_queue").doc(authedReq.user.uid), {
        uid: authedReq.user.uid,
        displayName,
        joinedAt: now,
        status: "matched",
        roomId: roomRef.id
      });
    });

    res.json({ status: "matched", roomId: roomRef.id });
  } catch {
    res.status(500).json({ error: "Unable to join random match." });
  }
});

router.get("/status", requireAuth, async (req, res: Response) => {
  const authedReq = req as AuthedRequest;
  const snapshot = await db.collection("match_queue").doc(authedReq.user.uid).get();
  if (!snapshot.exists) {
    res.json({ status: "idle" });
    return;
  }
  const queue = snapshot.data() as FirebaseFirestore.DocumentData;
  if (queue.status === "matched") {
    res.json({ status: "matched", roomId: typeof queue.roomId === "string" ? queue.roomId : undefined });
    return;
  }
  res.json({ status: "waiting" });
});

router.post("/leave", requireAuth, async (req, res: Response) => {
  const authedReq = req as AuthedRequest;
  await db.collection("match_queue").doc(authedReq.user.uid).delete();
  res.json({ ok: true, status: "idle" });
});

export default router;
