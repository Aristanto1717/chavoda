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
      : "PiTalk User";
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
    await reference.set(room);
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
      const snapshot = await transaction.get(reference);
      if (!snapshot.exists) throw Object.assign(new Error("Voice room not found."), { status: 404 });
      const room = snapshot.data() as FirebaseFirestore.DocumentData;
      const listenerCount = typeof room.listenerCount === "number" ? room.listenerCount + 1 : 1;
      transaction.update(reference, { listenerCount, updatedAt: FieldValue.serverTimestamp() });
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
  const parsed = z.object({ durationMinutes: z.number().int().min(0).max(240).optional() }).safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid durationMinutes", details: parsed.error.flatten() });
    return;
  }
  try {
    const result = await db.runTransaction(async (transaction) => {
      const reference = db.collection("voice_rooms").doc(id);
      const snapshot = await transaction.get(reference);
      if (!snapshot.exists) throw Object.assign(new Error("Voice room not found."), { status: 404 });
      const room = snapshot.data() as FirebaseFirestore.DocumentData;
      const listenerCount = typeof room.listenerCount === "number" ? Math.max(0, room.listenerCount - 1) : 0;
      transaction.update(reference, { listenerCount, updatedAt: FieldValue.serverTimestamp() });
      return { id, ...room, listenerCount };
    });
    const authedReq = req as AuthedRequest;
    if (parsed.data.durationMinutes !== undefined) {
      await awardRoomActivity({ roomId: id, uid: authedReq.user.uid, durationMinutes: parsed.data.durationMinutes });
    }
    res.json(result);
  } catch (error) {
    const status = typeof error === "object" && error !== null && "status" in error ? Number((error as { status: number }).status) : 500;
    res.status(status).json({ error: error instanceof Error ? error.message : "Unable to leave voice room." });
  }
});

router.post("/rooms/:id/heartbeat", requireAuth, async (req, res: Response) => {
  const id = roomId(req);
  const schema = z.object({ durationMinutes: z.number().int().min(0).max(240) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid durationMinutes", details: parsed.error.flatten() });
    return;
  }

  try {
    const authedReq = req as AuthedRequest;
    const award = await awardRoomActivity({ roomId: id, uid: authedReq.user.uid, durationMinutes: parsed.data.durationMinutes });
    res.json({ ok: true, awarded: award !== null, durationMinutes: parsed.data.durationMinutes });
  } catch (error) {
    const status = typeof error === "object" && error !== null && "status" in error ? Number((error as { status: number }).status) : 500;
    res.status(status).json({ error: error instanceof Error ? error.message : "Unable to record room activity." });
  }
});

router.get("/rooms/:id/token", requireAuth, async (req, res: Response) => {
  const id = roomId(req);
  const snapshot = await db.collection("voice_rooms").doc(id).get();
  if (!snapshot.exists) {
    res.status(404).json({ error: "Voice room not found." });
    return;
  }

  const authedReq = req as AuthedRequest;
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
