import { Router, type Response } from "express";
import { z } from "zod";
import { db, FieldValue } from "../lib/firebaseAdmin.js";
import { requireAuth, type AuthedRequest } from "../middleware/auth.js";
import { adapters, adapterStatus } from "../services/adapters/index.js";
import { awardRoomActivity } from "../services/rewardRulesService.js";
import { writeAuditLog } from "../services/auditService.js";
import type { RequestContext } from "../middleware/requestContext.js";

const router = Router();
export const ROOM_CATEGORIES = ["musik", "game", "ngobrol", "edukasi", "lainnya"] as const;
const createCategoryAliases = ["music", "game", "chat", "random", "other"] as const;
const categories = [...ROOM_CATEGORIES, ...createCategoryAliases] as const;

const createRoomSchema = z.object({
  name: z.string().trim().min(1).max(60),
  topic: z.string().trim().min(1).max(120),
  category: z.enum(categories)
});

function roomId(req: { params: Record<string, string | string[]> }, name = "id"): string {
  const value = req.params[name];
  return Array.isArray(value) ? value[0] : value;
}

function memberReference(id: string, uid: string) {
  return db.collection("voice_rooms").doc(id).collection("members").doc(uid);
}

function timestampMilliseconds(value: unknown): number | null {
  if (value instanceof Date) return value.getTime();
  if (typeof value === "number") return value;
  if (typeof value === "string") {
    const parsed = Date.parse(value);
    return Number.isNaN(parsed) ? null : parsed;
  }
  if (typeof value === "object" && value !== null) {
    if ("toMillis" in value && typeof value.toMillis === "function") return value.toMillis();
    if ("toDate" in value && typeof value.toDate === "function") return value.toDate().getTime();
    if ("_seconds" in value && typeof value._seconds === "number") return value._seconds * 1000;
  }
  return null;
}

function elapsedRoomMinutes(joinedAt: unknown): number {
  const startedAt = timestampMilliseconds(joinedAt);
  if (startedAt === null) return 0;
  return Math.max(0, Math.min(240, Math.floor((Date.now() - startedAt) / 60_000)));
}

router.get("/categories", requireAuth, (_req, res: Response) => {
  res.json(ROOM_CATEGORIES);
});

router.get("/rooms", requireAuth, async (req, res: Response) => {
  try {
    const category = typeof req.query.category === "string" ? req.query.category : undefined;
    let query = db.collection("voice_rooms").orderBy("createdAt", "desc").limit(20);
    if (category) query = db.collection("voice_rooms").where("category", "==", category).orderBy("createdAt", "desc").limit(20);
    const snapshot = await query.get();
    res.json(snapshot.docs.map((document) => ({ id: document.id, ...document.data() })));
  } catch {
    res.status(500).json({ error: "Unable to retrieve voice rooms." });
  }
});

router.post("/rooms", requireAuth, async (req, res: Response) => {
  const parsed = createRoomSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid voice room", details: parsed.error.flatten() });
    return;
  }

  try {
    const authedReq = req as AuthedRequest;
    const categoryMap: Record<string, (typeof ROOM_CATEGORIES)[number]> = {
      music: "musik", game: "game", chat: "ngobrol", random: "lainnya", other: "lainnya"
    };
    const category = categoryMap[parsed.data.category] ?? parsed.data.category as (typeof ROOM_CATEGORIES)[number];
    const userSnapshot = await db.collection("users").doc(authedReq.user.uid).get();
    const hostName = typeof userSnapshot.data()?.displayName === "string"
      ? userSnapshot.data()?.displayName as string
      : "Chavoda User";
    const reference = db.collection("voice_rooms").doc();
    const now = FieldValue.serverTimestamp();
    const room = {
      id: reference.id,
      name: parsed.data.name,
      topic: parsed.data.topic,
      category,
      hostId: authedReq.user.uid,
      hostName,
      listenerCount: 1,
      isLive: true,
      createdAt: now,
      updatedAt: now
    };
    const memberRef = memberReference(reference.id, authedReq.user.uid);
    await db.runTransaction(async (transaction) => {
      transaction.set(reference, room);
      transaction.set(memberRef, { uid: authedReq.user.uid, joinedAt: now });
    });
    res.status(200).json(room);
  } catch {
    res.status(500).json({ error: "Unable to create voice room." });
  }
});

router.get("/rooms/:id", requireAuth, async (req, res: Response) => {
  const id = roomId(req);
  const snapshot = await db.collection("voice_rooms").doc(id).get();
  if (!snapshot.exists) {
    res.status(404).json({ error: "Voice room not found." });
    return;
  }
  res.json({ id: snapshot.id, ...snapshot.data() });
});

router.post("/rooms/:id/join", requireAuth, async (req, res: Response) => {
  const id = roomId(req);
  try {
    const result = await db.runTransaction(async (transaction) => {
      const reference = db.collection("voice_rooms").doc(id);
      const membership = memberReference(id, (req as AuthedRequest).user.uid);
      const [snapshot, memberSnapshot] = await Promise.all([
        transaction.get(reference),
        transaction.get(membership)
      ]);
      if (!snapshot.exists) throw Object.assign(new Error("Voice room not found."), { status: 404 });
      const room = snapshot.data() as FirebaseFirestore.DocumentData;
      let listenerCount = typeof room.listenerCount === "number" ? room.listenerCount : 0;
      if (!memberSnapshot.exists) {
        listenerCount += 1;
        transaction.set(membership, { uid: (req as AuthedRequest).user.uid, joinedAt: FieldValue.serverTimestamp() });
        transaction.update(reference, { listenerCount, updatedAt: FieldValue.serverTimestamp() });
      }
      return { id, ...room, listenerCount };
    });
    res.json(result);
  } catch (error) {
    const status = typeof error === "object" && error !== null && "status" in error ? Number((error as { status: number }).status) : 500;
    res.status(status).json({ error: error instanceof Error ? error.message : "Unable to join voice room." });
  }
});

router.post("/rooms/:id/leave", requireAuth, async (req, res: Response) => {
  const id = roomId(req);
  const parsed = z.object({}).strict().safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid room leave request", details: parsed.error.flatten() });
    return;
  }
  try {
    const authedReq = req as AuthedRequest;
    const reference = db.collection("voice_rooms").doc(id);
    const membership = memberReference(id, authedReq.user.uid);
    const [initialRoom, initialMember] = await Promise.all([reference.get(), membership.get()]);
    if (!initialRoom.exists) {
      res.status(404).json({ error: "Voice room not found." });
      return;
    }
    if (!initialMember.exists) {
      res.status(409).json({ error: "You are not a member of this room." });
      return;
    }
    const result = await db.runTransaction(async (transaction) => {
      const [snapshot, memberSnapshot] = await Promise.all([
        transaction.get(reference),
        transaction.get(membership)
      ]);
      if (!snapshot.exists) throw Object.assign(new Error("Voice room not found."), { status: 404 });
      const room = snapshot.data() as FirebaseFirestore.DocumentData;
      if (!memberSnapshot.exists) {
        throw Object.assign(new Error("You are not a member of this room."), { status: 409 });
      }
      const listenerCount = Math.max(0, (typeof room.listenerCount === "number" ? room.listenerCount : 0) - 1);
      transaction.delete(membership);
      transaction.update(reference, { listenerCount, updatedAt: FieldValue.serverTimestamp() });
      return { id, ...room, listenerCount };
    });
    res.json(result);
  } catch (error) {
    const status = typeof error === "object" && error !== null && "status" in error ? Number((error as { status: number }).status) : 500;
    res.status(status).json({ error: error instanceof Error ? error.message : "Unable to leave voice room." });
  }
});

router.post("/rooms/:id/heartbeat", requireAuth, async (req, res: Response) => {
  const id = roomId(req);
  const parsed = z.object({}).strict().safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid room heartbeat", details: parsed.error.flatten() });
    return;
  }

  try {
    const authedReq = req as AuthedRequest;
    const [roomSnapshot, memberSnapshot] = await Promise.all([
      db.collection("voice_rooms").doc(id).get(),
      memberReference(id, authedReq.user.uid).get()
    ]);
    if (!roomSnapshot.exists) {
      res.status(404).json({ error: "Voice room not found." });
      return;
    }
    if (!memberSnapshot.exists) {
      res.status(403).json({ error: "Join the room before sending a heartbeat." });
      return;
    }
    const durationMinutes = elapsedRoomMinutes(memberSnapshot.data()?.joinedAt);
    if (!adapterStatus.livekit.enabled) {
      res.json({
        ok: true,
        awarded: false,
        durationMinutes,
        rewardEligible: false,
        livekitEnabled: false
      });
      return;
    }

    let livekitParticipant = false;
    try {
      const roomName = typeof roomSnapshot.data()?.name === "string"
        ? roomSnapshot.data()?.name as string
        : id;
      livekitParticipant = await adapters.livekit.hasParticipant({
        roomName,
        identity: authedReq.user.uid
      });
    } catch {
      res.status(502).json({
        error: "LiveKit participation verification unavailable",
        code: "LIVEKIT_PARTICIPATION_UNAVAILABLE"
      });
      return;
    }
    if (!livekitParticipant) {
      res.status(403).json({
        error: "LiveKit participation could not be verified",
        code: "LIVEKIT_PARTICIPANT_NOT_FOUND",
        awarded: false,
        durationMinutes,
        rewardEligible: false
      });
      return;
    }

    const award = await awardRoomActivity({
      roomId: id,
      uid: authedReq.user.uid,
      durationMinutes,
      livekitVerified: true
    });
    res.json({
      ok: true,
      awarded: award !== null,
      durationMinutes,
      rewardEligible: true,
      livekitEnabled: true
    });
  } catch (error) {
    const status = typeof error === "object" && error !== null && "status" in error ? Number((error as { status: number }).status) : 500;
    res.status(status).json({ error: error instanceof Error ? error.message : "Unable to record room activity." });
  }
});

router.get("/rooms/:id/token", requireAuth, async (req, res: Response) => {
  const id = roomId(req);
  const authedReq = req as AuthedRequest;
  const [snapshot, membership] = await Promise.all([
    db.collection("voice_rooms").doc(id).get(),
    memberReference(id, authedReq.user.uid).get()
  ]);
  if (!snapshot.exists) {
    res.status(404).json({ error: "Voice room not found." });
    return;
  }
  if (!membership.exists) {
    res.status(403).json({ error: "Join the room before requesting a voice token." });
    return;
  }
  try {
    const token = await adapters.livekit.createToken({
      roomName: typeof snapshot.data()?.name === "string" ? snapshot.data()?.name as string : id,
      identity: authedReq.user.uid,
      ttlSeconds: 3600
    });
    if (token.stub) {
      res.json({ stub: true, token: token.token, url: token.url, message: "Voice belum aktif" });
      return;
    }
    await writeAuditLog({
      actorUid: authedReq.user.uid,
      action: "livekit_token_issue",
      targetType: "voice_room",
      targetId: id,
      metadata: { roomName: typeof snapshot.data()?.name === "string" ? snapshot.data()?.name : id, ttlSeconds: 3600 },
      requestId: (req as RequestContext).requestId
    }).catch(() => undefined);
    res.json({ stub: false, token: token.token, url: token.url, message: "LiveKit aktif" });
  } catch {
    if (adapterStatus.livekit.enabled) {
      res.status(502).json({ error: "LiveKit adapter unavailable", code: "LIVEKIT_ADAPTER_ERROR", stub: false });
      return;
    }
    res.json({ stub: true, message: "Voice belum aktif" });
  }
});

export default router;
