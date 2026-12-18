import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { db, FieldValue } from "../lib/firebaseAdmin.js";
import { requireAuth, type AuthedRequest } from "../middleware/auth.js";
import { createRateLimiter } from "../middleware/rateLimit.js";

const router = Router();
const messageLimit = createRateLimiter(30, 60_000, (req) => {
  const uid = (req as Request & { user?: { uid?: string } }).user?.uid;
  return uid ? `uid:${uid}` : `ip:${req.ip || req.socket.remoteAddress || "unknown-ip"}`;
});

function threadId(uid1: string, uid2: string): string {
  const [first, second] = [uid1, uid2].sort();
  return `${first.length}_${first}_${second}`;
}

function isParticipant(thread: FirebaseFirestore.DocumentData, uid: string): boolean {
  return Array.isArray(thread.participants) && thread.participants.includes(uid);
}

router.get("/threads", requireAuth, async (req, res: Response) => {
  const authedReq = req as AuthedRequest;
  try {
    const snapshot = await db.collection("chat_threads")
      .where("participants", "array-contains", authedReq.user.uid)
      .orderBy("lastMessageAt", "desc")
      .limit(20)
      .get();
    res.json(snapshot.docs.map((document) => ({ id: document.id, ...document.data() })));
  } catch {
    res.status(500).json({ error: "Unable to retrieve chat threads", code: "CHAT_THREADS_READ_FAILED" });
  }
});

router.post("/threads", requireAuth, async (req, res: Response) => {
  const schema = z.object({ otherUserId: z.string().trim().min(1).max(128) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid chat thread request", code: "VALIDATION_ERROR", details: parsed.error.flatten() });
    return;
  }

  const authedReq = req as AuthedRequest;
  if (parsed.data.otherUserId === authedReq.user.uid) {
    res.status(400).json({ error: "Cannot create a chat thread with yourself", code: "SELF_CHAT" });
    return;
  }

  try {
    const otherSnapshot = await db.collection("users").doc(parsed.data.otherUserId).get();
    if (!otherSnapshot.exists) {
      res.status(404).json({ error: "Chat recipient not found", code: "USER_NOT_FOUND" });
      return;
    }

    const id = threadId(authedReq.user.uid, parsed.data.otherUserId);
    const reference = db.collection("chat_threads").doc(id);
    const now = FieldValue.serverTimestamp();
    const existing = await reference.get();
    if (existing.exists) {
      res.json({ id: existing.id, ...existing.data() });
      return;
    }

    const thread = {
      id,
      participants: [authedReq.user.uid, parsed.data.otherUserId].sort(),
      lastMessage: "",
      lastMessageAt: now,
      createdAt: now
    };
    await reference.set(thread);
    res.status(200).json(thread);
  } catch {
    res.status(500).json({ error: "Unable to create chat thread", code: "CHAT_THREAD_CREATE_FAILED" });
  }
});

router.get("/threads/:id/messages", requireAuth, async (req, res: Response) => {
  const authedReq = req as AuthedRequest;
  const threadId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  try {
    const threadSnapshot = await db.collection("chat_threads").doc(threadId).get();
    if (!threadSnapshot.exists) {
      res.status(404).json({ error: "Chat thread not found", code: "THREAD_NOT_FOUND" });
      return;
    }
    if (!isParticipant(threadSnapshot.data() as FirebaseFirestore.DocumentData, authedReq.user.uid)) {
      res.status(403).json({ error: "Not a chat participant", code: "CHAT_FORBIDDEN" });
      return;
    }

    const snapshot = await db.collection("chat_threads").doc(threadId).collection("messages")
      .orderBy("createdAt", "asc")
      .limit(50)
      .get();
    res.json(snapshot.docs.map((document) => ({ id: document.id, ...document.data() })));
  } catch {
    res.status(500).json({ error: "Unable to retrieve messages", code: "CHAT_MESSAGES_READ_FAILED" });
  }
});

router.post("/threads/:id/messages", requireAuth, messageLimit, async (req, res: Response) => {
  const authedReq = req as AuthedRequest;
  const threadId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const schema = z.object({ text: z.string().trim().min(1).max(1000) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid chat message", code: "VALIDATION_ERROR", details: parsed.error.flatten() });
    return;
  }

  try {
    const threadRef = db.collection("chat_threads").doc(threadId);
    const threadSnapshot = await threadRef.get();
    if (!threadSnapshot.exists) {
      res.status(404).json({ error: "Chat thread not found", code: "THREAD_NOT_FOUND" });
      return;
    }
    if (!isParticipant(threadSnapshot.data() as FirebaseFirestore.DocumentData, authedReq.user.uid)) {
      res.status(403).json({ error: "Not a chat participant", code: "CHAT_FORBIDDEN" });
      return;
    }

    const messageRef = threadRef.collection("messages").doc();
    const now = FieldValue.serverTimestamp();
    await db.runTransaction(async (transaction) => {
      transaction.set(messageRef, { id: messageRef.id, senderId: authedReq.user.uid, text: parsed.data.text, createdAt: now });
      transaction.update(threadRef, { lastMessage: parsed.data.text, lastMessageAt: now });
    });
    res.status(200).json({ id: messageRef.id, senderId: authedReq.user.uid, text: parsed.data.text, createdAt: now });
  } catch {
    res.status(500).json({ error: "Unable to send chat message", code: "CHAT_MESSAGE_SEND_FAILED" });
  }
});

export default router;
