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

class ChatRouteError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string
  ) {
    super(message);
  }
}

function threadId(uid1: string, uid2: string): string {
  const [first, second] = [uid1, uid2].sort();
  return `${first.length}_${first}_${second}`;
}

function isParticipant(thread: FirebaseFirestore.DocumentData, uid: string): boolean {
  return Array.isArray(thread.participants) && thread.participants.includes(uid);
}

function friendshipRefs(uid: string, otherUid: string) {
  return [
    db.collection("friendships").doc(uid).collection("friends").doc(otherUid),
    db.collection("friendships").doc(otherUid).collection("friends").doc(uid)
  ];
}

async function areFriends(uid: string, otherUid: string): Promise<boolean> {
  const [ownFriendship, reciprocalFriendship] = await Promise.all(
    friendshipRefs(uid, otherUid).map((reference) => reference.get())
  );
  return ownFriendship.exists && reciprocalFriendship.exists;
}

function respondChatError(error: unknown, res: Response, fallback: string, fallbackCode: string): void {
  if (error instanceof ChatRouteError) {
    res.status(error.status).json({ error: error.message, code: error.code });
    return;
  }
  res.status(500).json({ error: fallback, code: fallbackCode });
}

router.get("/threads", requireAuth, async (req, res: Response) => {
  const authedReq = req as AuthedRequest;
  const cursorId = typeof req.query.cursor === "string" ? req.query.cursor.trim() : "";
  const limit = typeof req.query.limit === "string" ? Number(req.query.limit) : 20;
  const safeLimit = Number.isInteger(limit) ? Math.min(Math.max(limit, 1), 50) : 20;
  try {
    let query = db.collection("chat_threads")
      .where("participants", "array-contains", authedReq.user.uid)
      .orderBy("lastMessageAt", "desc");
    if (cursorId) {
      const cursor = await db.collection("chat_threads").doc(cursorId).get();
      if (!cursor.exists) {
        res.status(400).json({ error: "Invalid chat cursor", code: "INVALID_CURSOR" });
        return;
      }
      query = query.startAfter(cursor);
    }
    const snapshot = await query.limit(safeLimit + 1).get();
    const hasMore = snapshot.docs.length > safeLimit;
    const pageDocs = hasMore ? snapshot.docs.slice(0, safeLimit) : snapshot.docs;
    const threads = pageDocs.map((document) => ({
      id: document.id,
      ...(document.data() as FirebaseFirestore.DocumentData)
    })) as Array<FirebaseFirestore.DocumentData & { id: string }>;
    const enrichedResults = await Promise.all(threads.map(async (thread) => {
      const participants = Array.isArray(thread.participants) ? thread.participants as string[] : [];
      const otherUserId = participants.find((uid) => uid !== authedReq.user.uid);
      if (!otherUserId || !await areFriends(authedReq.user.uid, otherUserId)) return null;
      const profile = await db.collection("users").doc(otherUserId).get();
      const profileData = profile.exists ? profile.data() as FirebaseFirestore.DocumentData : null;
      const currentYear = new Date().getFullYear();
      const birthYear = profileData?.birthYear;
      return {
        ...thread,
        otherUserName: typeof profileData?.displayName === "string" && profileData.displayName.trim()
          ? profileData.displayName.trim()
          : "Chavoda User",
        otherUserPhotoURL: typeof profileData?.photoURL === "string" ? profileData.photoURL : "",
        otherUserGender: profileData?.gender === "male" || profileData?.gender === "female" || profileData?.gender === "other"
          ? profileData.gender
          : null,
        otherUserAge: typeof birthYear === "number" && Number.isInteger(birthYear) && birthYear >= 1900 && birthYear <= currentYear
          ? currentYear - birthYear
          : null
      };
    }));
    res.json({
      threads: enrichedResults.filter((thread) => thread !== null),
      nextCursor: hasMore ? pageDocs[pageDocs.length - 1]?.id ?? null : null
    });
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
    const id = threadId(authedReq.user.uid, parsed.data.otherUserId);
    const reference = db.collection("chat_threads").doc(id);
    const now = FieldValue.serverTimestamp();
    const [ownFriendshipRef, reciprocalFriendshipRef] = friendshipRefs(authedReq.user.uid, parsed.data.otherUserId);
    const thread = await db.runTransaction(async (transaction) => {
      const [otherSnapshot, ownFriendship, reciprocalFriendship, existing] = await Promise.all([
        transaction.get(db.collection("users").doc(parsed.data.otherUserId)),
        transaction.get(ownFriendshipRef),
        transaction.get(reciprocalFriendshipRef),
        transaction.get(reference)
      ]);
      if (!otherSnapshot.exists) throw new ChatRouteError("Chat recipient not found", 404, "USER_NOT_FOUND");
      if (!ownFriendship.exists || !reciprocalFriendship.exists) {
        throw new ChatRouteError("You can only chat with a friend", 403, "NOT_FRIENDS");
      }
      if (existing.exists) return { id: existing.id, ...existing.data() };

      const created = {
        id,
        participants: [authedReq.user.uid, parsed.data.otherUserId].sort(),
        lastMessage: "",
        lastMessageAt: now,
        createdAt: now
      };
      transaction.set(reference, created);
      return created;
    });
    res.status(200).json(thread);
  } catch (error) {
    respondChatError(error, res, "Unable to create chat thread", "CHAT_THREAD_CREATE_FAILED");
  }
});

router.get("/threads/:id/messages", requireAuth, async (req, res: Response) => {
  const authedReq = req as AuthedRequest;
  const threadId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const cursorId = typeof req.query.cursor === "string" ? req.query.cursor.trim() : "";
  const limit = typeof req.query.limit === "string" ? Number(req.query.limit) : 50;
  const safeLimit = Number.isInteger(limit) ? Math.min(Math.max(limit, 1), 100) : 50;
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
    const otherUserId = (threadSnapshot.data()?.participants as string[]).find((uid) => uid !== authedReq.user.uid);
    if (!otherUserId || !await areFriends(authedReq.user.uid, otherUserId)) {
      res.status(403).json({ error: "You can only read chat messages from a friend", code: "NOT_FRIENDS" });
      return;
    }

    let query = db.collection("chat_threads").doc(threadId).collection("messages")
      .orderBy("createdAt", "desc");
    if (cursorId) {
      const cursor = await db.collection("chat_threads").doc(threadId).collection("messages").doc(cursorId).get();
      if (!cursor.exists) {
        res.status(400).json({ error: "Invalid chat message cursor", code: "INVALID_CURSOR" });
        return;
      }
      query = query.startAfter(cursor);
    }
    const snapshot = await query.limit(safeLimit + 1).get();
    const hasMore = snapshot.docs.length > safeLimit;
    const pageDocs = hasMore ? snapshot.docs.slice(0, safeLimit) : snapshot.docs;
    const messages = pageDocs
      .map((document) => ({ id: document.id, ...document.data() }))
      .reverse();
    res.json({ messages, nextCursor: hasMore ? pageDocs[pageDocs.length - 1]?.id ?? null : null });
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
    const messageRef = threadRef.collection("messages").doc();
    const now = FieldValue.serverTimestamp();
    await db.runTransaction(async (transaction) => {
      const threadSnapshot = await transaction.get(threadRef);
      if (!threadSnapshot.exists) throw new ChatRouteError("Chat thread not found", 404, "THREAD_NOT_FOUND");
      const thread = threadSnapshot.data() as FirebaseFirestore.DocumentData;
      if (!isParticipant(thread, authedReq.user.uid)) {
        throw new ChatRouteError("Not a chat participant", 403, "CHAT_FORBIDDEN");
      }
      const otherUserId = (thread.participants as string[]).find((uid) => uid !== authedReq.user.uid);
      if (!otherUserId) throw new ChatRouteError("Invalid chat participants", 400, "INVALID_THREAD");
      const [ownFriendship, reciprocalFriendship] = await Promise.all(
        friendshipRefs(authedReq.user.uid, otherUserId).map((reference) => transaction.get(reference))
      );
      if (!ownFriendship.exists || !reciprocalFriendship.exists) {
        throw new ChatRouteError("You can only chat with a friend", 403, "NOT_FRIENDS");
      }
      transaction.set(messageRef, { id: messageRef.id, senderId: authedReq.user.uid, text: parsed.data.text, createdAt: now });
      transaction.update(threadRef, { lastMessage: parsed.data.text, lastMessageAt: now });
    });
    res.status(200).json({ id: messageRef.id, senderId: authedReq.user.uid, text: parsed.data.text, createdAt: now });
  } catch (error) {
    respondChatError(error, res, "Unable to send chat message", "CHAT_MESSAGE_SEND_FAILED");
  }
});

export default router;
