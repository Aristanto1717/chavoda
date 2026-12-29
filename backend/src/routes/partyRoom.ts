import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { db, FieldValue } from "../lib/firebaseAdmin.js";
import { requireAuth, type AuthedRequest } from "../middleware/auth.js";
import { createRateLimiter } from "../middleware/rateLimit.js";
import type { RequestContext } from "../middleware/requestContext.js";
import {
  closeRoom,
  createRoom,
  getRoom,
  joinRoom,
  leaveRoom,
  listRooms,
  PartyRoomServiceError
} from "../services/partyRoomService.js";

const router = Router();
const SEAT_COUNT = 10;
const roomTypes = ["public", "private", "password"] as const;
const roomCategories = ["musik", "game", "ngobrol", "edukasi", "lainnya"] as const;
const roomMessageLimit = createRateLimiter(30, 60_000, (req) => {
  const uid = (req as Request & { user?: { uid?: string } }).user?.uid;
  return uid ? `uid:${uid}` : `ip:${req.ip || req.socket.remoteAddress || "unknown-ip"}`;
});

class RouteError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

function routeId(req: { params: Record<string, string | string[]> }, key: string): string {
  const value = req.params[key];
  return Array.isArray(value) ? value[0] : value;
}

function uidOf(req: AuthedRequest): string {
  return req.user.uid;
}

function roomRef(roomId: string) {
  return db.collection("rooms").doc(roomId);
}

function seatRef(roomId: string, seatNumber: number) {
  return roomRef(roomId).collection("seats").doc(String(seatNumber));
}

function memberRef(roomId: string, uid: string) {
  return roomRef(roomId).collection("members").doc(uid);
}

function requestRef(roomId: string, uid: string) {
  return roomRef(roomId).collection("micRequests").doc(uid);
}

function banRef(roomId: string, uid: string) {
  return roomRef(roomId).collection("bans").doc(uid);
}

function inviteRef(roomId: string, uid: string) {
  return roomRef(roomId).collection("invites").doc(uid);
}

function seatReferences(roomId: string) {
  return Array.from({ length: SEAT_COUNT }, (_, index) => seatRef(roomId, index + 1));
}

function readError(error: unknown, fallback: string, res: Response): void {
  if (error instanceof RouteError || error instanceof PartyRoomServiceError) {
    res.status(error.status).json({
      error: error.message,
      ...(error instanceof PartyRoomServiceError && error.roomId ? { roomId: error.roomId } : {})
    });
    return;
  }
  console.error("[party-room] request failed", error);
  res.status(500).json({ error: fallback });
}

function assertOpenRoom(room: FirebaseFirestore.DocumentData): void {
  if (room.isLive !== true) throw new RouteError("Room is closed.", 409);
}

function assertModerator(role: unknown): asserts role is "host" | "moderator" {
  if (role !== "host" && role !== "moderator") {
    throw new RouteError("Host or moderator role required.", 403);
  }
}

type ModerationAction = "mute_other" | "kick" | "lock" | "approve" | "reject" | "appoint_moderator";

function addModerationAudit(
  transaction: FirebaseFirestore.Transaction,
  req: RequestContext,
  actorUid: string,
  action: ModerationAction,
  targetType: string,
  targetId: string,
  metadata: Record<string, unknown> = {}
): void {
  const reference = db.collection("audit_logs").doc();
  transaction.set(reference, {
    id: reference.id,
    actorUid,
    action,
    targetType,
    targetId,
    metadata,
    requestId: req.requestId,
    createdAt: FieldValue.serverTimestamp()
  });
}

function parseSeatNumber(raw: string): number {
  const parsed = z.coerce.number().int().min(1).max(SEAT_COUNT).safeParse(raw);
  if (!parsed.success) throw new RouteError("Invalid seat number.", 400);
  return parsed.data;
}

async function userName(uid: string): Promise<string> {
  const snapshot = await db.collection("users").doc(uid).get();
  const name = snapshot.data()?.displayName;
  return typeof name === "string" && name.trim() ? name.trim().slice(0, 80) : "Chavoda User";
}

const createRoomSchema = z.object({
  name: z.string().trim().min(1).max(80),
  description: z.string().trim().max(300).default(""),
  category: z.enum(roomCategories),
  type: z.enum(roomTypes).default("public"),
  password: z.string().min(1).max(128).optional(),
  rules: z.string().trim().max(1000).optional(),
  welcomeMessage: z.string().trim().max(500).optional()
}).strict().superRefine((value, context) => {
  if (value.type === "password" && !value.password) {
    context.addIssue({ code: "custom", path: ["password"], message: "Password is required for password rooms." });
  }
  if (value.type !== "password" && value.password !== undefined) {
    context.addIssue({ code: "custom", path: ["password"], message: "Password is only allowed for password rooms." });
  }
});

const joinSchema = z.object({ password: z.string().max(128).optional() }).strict();
const selfMicSchema = z.object({ micEnabled: z.boolean() }).strict();
const lockSchema = z.object({ locked: z.boolean() }).strict();
const muteSchema = z.object({ muted: z.boolean() }).strict();
const kickSchema = z.object({
  ban: z.boolean().default(true),
  reason: z.string().trim().max(300).optional()
}).strict();

router.post("/", requireAuth, async (req, res: Response) => {
  const parsed = createRoomSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid party room", details: parsed.error.flatten() });
    return;
  }
  try {
    const uid = uidOf(req as AuthedRequest);
    const result = await createRoom({
      ...parsed.data,
      hostId: uid,
      hostName: await userName(uid)
    });
    const detail = await getRoom({ roomId: result.roomId, uid });
    res.status(201).json({ ...detail.room, roomId: result.roomId });
  } catch (error) {
    readError(error, "Unable to create party room.", res);
  }
});

router.get("/", requireAuth, async (req, res: Response) => {
  try {
    const limit = req.query.limit === undefined ? 20 : Number(req.query.limit);
    const cursor = typeof req.query.cursor === "string" ? req.query.cursor : undefined;
    res.json(await listRooms({ limit, cursor }));
  } catch (error) {
    readError(error, "Unable to retrieve party rooms.", res);
  }
});

router.get("/:id", requireAuth, async (req, res: Response) => {
  try {
    const id = routeId(req, "id");
    const uid = uidOf(req as AuthedRequest);
    const detail = await getRoom({ roomId: id, uid });
    const role = detail.members.find((member) => member.uid === uid)?.role;
    const requests = role === "host" || role === "moderator"
      ? await roomRef(id).collection("micRequests").where("status", "==", "pending").orderBy("requestedAt", "asc").get()
      : null;
    res.json({ ...detail, micRequests: requests?.docs.map((document) => document.data()) ?? [] });
  } catch (error) {
    readError(error, "Unable to retrieve party room.", res);
  }
});

router.get("/:id/messages", requireAuth, async (req, res: Response) => {
  try {
    const id = routeId(req, "id");
    const uid = uidOf(req as AuthedRequest);
    const cursor = typeof req.query.cursor === "string" ? req.query.cursor : undefined;
    const [roomSnapshot, memberSnapshot] = await Promise.all([
      roomRef(id).get(),
      memberRef(id, uid).get()
    ]);
    if (!roomSnapshot.exists) throw new RouteError("Party room not found.", 404);
    if (!memberSnapshot.exists) throw new RouteError("Join the room to read its chat.", 403);

    const messagesCollection = roomRef(id).collection("messages");
    let query: FirebaseFirestore.Query = messagesCollection.orderBy("createdAt", "desc");
    if (cursor) {
      const cursorSnapshot = await messagesCollection.doc(cursor).get();
      if (!cursorSnapshot.exists) throw new RouteError("Invalid message cursor.", 400);
      query = query.startAfter(cursorSnapshot);
    }
    const snapshot = await query.limit(50).get();
    const messages = snapshot.docs.map((document) => {
      const data = document.data();
      const timestamp = data.createdAt;
      const createdAt = timestamp && typeof timestamp === "object" && "toDate" in timestamp
        && typeof (timestamp as { toDate?: unknown }).toDate === "function"
        ? (timestamp as FirebaseFirestore.Timestamp).toDate().toISOString()
        : timestamp ?? null;
      return {
        id: document.id,
        senderId: typeof data.senderId === "string" ? data.senderId : data.uid,
        senderName: typeof data.senderName === "string" ? data.senderName : data.userName,
        text: data.text,
        createdAt
      };
    }).reverse();
    res.json({
      messages,
      nextCursor: snapshot.docs.length === 50 ? snapshot.docs[snapshot.docs.length - 1].id : null
    });
  } catch (error) {
    readError(error, "Unable to retrieve party room chat.", res);
  }
});

router.post("/:id/messages", requireAuth, roomMessageLimit, async (req, res: Response) => {
  const parsed = z.object({ text: z.string().trim().min(1).max(500) }).strict().safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid party room message." });
    return;
  }
  try {
    const id = routeId(req, "id");
    const uid = uidOf(req as AuthedRequest);
    const displayName = await userName(uid);
    const room = roomRef(id);
    const member = memberRef(id, uid);
    const messageRef = room.collection("messages").doc();
    const createdAt = new Date().toISOString();
    await db.runTransaction(async (transaction) => {
      const [roomSnapshot, memberSnapshot] = await Promise.all([
        transaction.get(room),
        transaction.get(member)
      ]);
      if (!roomSnapshot.exists) throw new RouteError("Party room not found.", 404);
      assertOpenRoom(roomSnapshot.data() as FirebaseFirestore.DocumentData);
      if (!memberSnapshot.exists) throw new RouteError("Join the room to send a message.", 403);
      transaction.set(messageRef, {
        id: messageRef.id,
        senderId: uid,
        senderName: displayName,
        text: parsed.data.text,
        createdAt: FieldValue.serverTimestamp()
      });
    });
    res.status(200).json({
      message: { id: messageRef.id, senderId: uid, senderName: displayName, text: parsed.data.text, createdAt }
    });
  } catch (error) {
    readError(error, "Unable to send party room message.", res);
  }
});

router.post("/:id/join", requireAuth, async (req, res: Response) => {
  const parsed = joinSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid party room join request." });
    return;
  }
  try {
    const id = routeId(req, "id");
    const uid = uidOf(req as AuthedRequest);
    const result = await joinRoom({
      roomId: id,
      uid,
      userName: await userName(uid),
      password: parsed.data.password
    });
    res.json(result);
  } catch (error) {
    readError(error, "Unable to join party room.", res);
  }
});

router.post("/:id/leave", requireAuth, async (req, res: Response) => {
  try {
    const id = routeId(req, "id");
    const uid = uidOf(req as AuthedRequest);
    res.json({ ok: true, ...await leaveRoom({ roomId: id, uid }) });
  } catch (error) {
    readError(error, "Unable to leave party room.", res);
  }
});

router.post("/:id/me/mic", requireAuth, async (req, res: Response) => {
  const parsed = selfMicSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Expected a micEnabled boolean." });
    return;
  }
  try {
    const id = routeId(req, "id");
    const uid = uidOf(req as AuthedRequest);
    const seats = seatReferences(id);
    const seatNumber = await db.runTransaction(async (transaction) => {
      const [roomSnapshot, memberSnapshot, ...seatSnapshots] = await Promise.all([
        transaction.get(roomRef(id)),
        transaction.get(memberRef(id, uid)),
        ...seats.map((seat) => transaction.get(seat))
      ]);
      if (!roomSnapshot.exists) throw new RouteError("Party room not found.", 404);
      if (!memberSnapshot.exists) throw new RouteError("Join the room before changing your microphone.", 403);
      const role = memberSnapshot.data()?.role;
      if (role !== "host" && role !== "moderator" && role !== "speaker") {
        throw new RouteError("A microphone seat is required.", 403);
      }
      const seatIndex = seatSnapshots.findIndex((seat) =>
        seat.exists && seat.data()?.status === "occupied" && seat.data()?.userId === uid
      );
      if (seatIndex < 0) throw new RouteError("Your occupied microphone seat was not found.", 404);
      transaction.update(seats[seatIndex], { micEnabled: parsed.data.micEnabled });
      transaction.update(memberRef(id, uid), { micEnabled: parsed.data.micEnabled });
      return seatIndex + 1;
    });
    res.json({ ok: true, seatNumber, micEnabled: parsed.data.micEnabled });
  } catch (error) {
    readError(error, "Unable to update your microphone.", res);
  }
});

router.post("/:id/mic-request", requireAuth, async (req, res: Response) => {
  try {
    const id = routeId(req, "id");
    const uid = uidOf(req as AuthedRequest);
    const name = await userName(uid);
    const result = await db.runTransaction(async (transaction) => {
      const reference = roomRef(id);
      const membership = memberRef(id, uid);
      const ban = banRef(id, uid);
      const request = requestRef(id, uid);
      const [roomSnapshot, memberSnapshot, banSnapshot, requestSnapshot, ...seatSnapshots] = await Promise.all([
        transaction.get(reference),
        transaction.get(membership),
        transaction.get(ban),
        transaction.get(request),
        ...seatReferences(id).map((seat) => transaction.get(seat))
      ]);
      if (!roomSnapshot.exists) throw new RouteError("Party room not found.", 404);
      assertOpenRoom(roomSnapshot.data() as FirebaseFirestore.DocumentData);
      if (banSnapshot.exists) throw new RouteError("You are banned from this room.", 403);
      if (!memberSnapshot.exists) throw new RouteError("Join the room before requesting a microphone.", 409);
      if (memberSnapshot.data()?.role !== "listener") {
        throw new RouteError("Only listeners can request a microphone.", 409);
      }
      if (requestSnapshot.exists && requestSnapshot.data()?.status === "pending") {
        const seatsAvailable = seatSnapshots.some((seat) => seat.exists && seat.data()?.status === "empty");
        return { request: requestSnapshot.data(), queued: !seatsAvailable, alreadyRequested: true };
      }
      const seatsAvailable = seatSnapshots.some((seat) => seat.exists && seat.data()?.status === "empty");
      const micRequest = {
        uid,
        userName: name,
        status: "pending",
        requestedAt: FieldValue.serverTimestamp()
      };
      transaction.set(request, micRequest);
      return { request: micRequest, queued: !seatsAvailable, alreadyRequested: false };
    });
    res.status(201).json(result);
  } catch (error) {
    readError(error, "Unable to request a microphone.", res);
  }
});

router.post("/:id/mic-requests/:uid/approve", requireAuth, async (req, res: Response) => {
  try {
    const id = routeId(req, "id");
    const targetUid = routeId(req, "uid");
    const actorUid = uidOf(req as AuthedRequest);
    const seats = seatReferences(id);
    const result = await db.runTransaction(async (transaction) => {
      const [roomSnapshot, actorSnapshot, targetSnapshot, micRequestSnapshot, banSnapshot, ...seatSnapshots] = await Promise.all([
        transaction.get(roomRef(id)),
        transaction.get(memberRef(id, actorUid)),
        transaction.get(memberRef(id, targetUid)),
        transaction.get(requestRef(id, targetUid)),
        transaction.get(banRef(id, targetUid)),
        ...seats.map((seat) => transaction.get(seat))
      ]);
      if (!roomSnapshot.exists) throw new RouteError("Party room not found.", 404);
      assertOpenRoom(roomSnapshot.data() as FirebaseFirestore.DocumentData);
      assertModerator(actorSnapshot.data()?.role);
      if (banSnapshot.exists) throw new RouteError("User is banned from this room.", 403);
      if (!targetSnapshot.exists) throw new RouteError("Room member not found.", 404);
      if (targetSnapshot.data()?.role !== "listener") throw new RouteError("Target is not a listener.", 400);
      if (!micRequestSnapshot.exists || micRequestSnapshot.data()?.status !== "pending") {
        throw new RouteError("No pending microphone request.", 400);
      }
      const freeSeatIndex = seatSnapshots.findIndex((seat) => seat.exists && seat.data()?.status === "empty");
      if (freeSeatIndex < 0) throw new RouteError("All microphone seats are occupied or locked.", 409);
      const seatNumber = freeSeatIndex + 1;
      transaction.update(seats[freeSeatIndex], {
        seatNumber,
        userId: targetUid,
        userName: micRequestSnapshot.data()?.userName ?? "Chavoda User",
        status: "occupied",
        micEnabled: true,
        joinedAt: FieldValue.serverTimestamp()
      });
      transaction.update(memberRef(id, targetUid), { role: "speaker", micEnabled: true });
      transaction.update(requestRef(id, targetUid), { status: "approved" });
      const room = roomSnapshot.data() as FirebaseFirestore.DocumentData;
      transaction.update(roomRef(id), {
        listenerCount: Math.max(0, (typeof room.listenerCount === "number" ? room.listenerCount : 0) - 1),
        updatedAt: FieldValue.serverTimestamp()
      });
      addModerationAudit(
        transaction,
        req as RequestContext,
        actorUid,
        "approve",
        "party_room_member",
        targetUid,
        { roomId: id, seatNumber }
      );
      return { uid: targetUid, seatNumber, role: "speaker" };
    });
    res.json({ ok: true, ...result });
  } catch (error) {
    readError(error, "Unable to approve microphone request.", res);
  }
});

router.post("/:id/mic-requests/:uid/reject", requireAuth, async (req, res: Response) => {
  try {
    const id = routeId(req, "id");
    const targetUid = routeId(req, "uid");
    const actorUid = uidOf(req as AuthedRequest);
    await db.runTransaction(async (transaction) => {
      const [roomSnapshot, actorSnapshot, targetSnapshot, requestSnapshot] = await Promise.all([
        transaction.get(roomRef(id)),
        transaction.get(memberRef(id, actorUid)),
        transaction.get(memberRef(id, targetUid)),
        transaction.get(requestRef(id, targetUid))
      ]);
      if (!roomSnapshot.exists) throw new RouteError("Party room not found.", 404);
      assertModerator(actorSnapshot.data()?.role);
      if (!targetSnapshot.exists) throw new RouteError("Room member not found.", 404);
      if (targetSnapshot.data()?.role !== "listener") throw new RouteError("Target is not a listener.", 400);
      if (!requestSnapshot.exists || requestSnapshot.data()?.status !== "pending") {
        throw new RouteError("No pending microphone request.", 400);
      }
      transaction.update(requestRef(id, targetUid), { status: "rejected" });
      addModerationAudit(
        transaction,
        req as RequestContext,
        actorUid,
        "reject",
        "party_room_member",
        targetUid,
        { roomId: id }
      );
    });
    res.json({ ok: true, uid: targetUid, status: "rejected" });
  } catch (error) {
    readError(error, "Unable to reject microphone request.", res);
  }
});

router.post("/:id/seats/:seatNumber/lock", requireAuth, async (req, res: Response) => {
  const parsed = lockSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Expected a locked boolean." });
    return;
  }
  try {
    const id = routeId(req, "id");
    const seatNumber = parseSeatNumber(routeId(req, "seatNumber"));
    const actorUid = uidOf(req as AuthedRequest);
    await db.runTransaction(async (transaction) => {
      const [roomSnapshot, actorSnapshot, seatSnapshot] = await Promise.all([
        transaction.get(roomRef(id)),
        transaction.get(memberRef(id, actorUid)),
        transaction.get(seatRef(id, seatNumber))
      ]);
      if (!roomSnapshot.exists) throw new RouteError("Party room not found.", 404);
      assertModerator(actorSnapshot.data()?.role);
      if (!seatSnapshot.exists) throw new RouteError("Seat not found.", 404);
      const seat = seatSnapshot.data() as FirebaseFirestore.DocumentData;
      if (seatNumber === 1 && parsed.data.locked) throw new RouteError("The host seat cannot be locked.", 400);
      if (seat.status === "occupied") throw new RouteError("An occupied seat cannot be locked.", 400);
      transaction.update(seatRef(id, seatNumber), {
        status: parsed.data.locked ? "locked" : "empty",
        micEnabled: false
      });
      addModerationAudit(
        transaction,
        req as RequestContext,
        actorUid,
        "lock",
        "party_room_seat",
        `${id}:${seatNumber}`,
        { roomId: id, seatNumber, locked: parsed.data.locked }
      );
    });
    res.json({ ok: true, seatNumber, status: parsed.data.locked ? "locked" : "empty" });
  } catch (error) {
    readError(error, "Unable to update microphone seat.", res);
  }
});

router.post("/:id/seats/:seatNumber/mute", requireAuth, async (req, res: Response) => {
  const parsed = muteSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Expected a muted boolean." });
    return;
  }
  try {
    const id = routeId(req, "id");
    const seatNumber = parseSeatNumber(routeId(req, "seatNumber"));
    const actorUid = uidOf(req as AuthedRequest);
    await db.runTransaction(async (transaction) => {
      const [roomSnapshot, actorSnapshot, seatSnapshot] = await Promise.all([
        transaction.get(roomRef(id)),
        transaction.get(memberRef(id, actorUid)),
        transaction.get(seatRef(id, seatNumber))
      ]);
      if (!roomSnapshot.exists) throw new RouteError("Party room not found.", 404);
      assertModerator(actorSnapshot.data()?.role);
      if (!seatSnapshot.exists) throw new RouteError("Seat not found.", 404);
      const seat = seatSnapshot.data() as FirebaseFirestore.DocumentData;
      if (seat.status !== "occupied" || typeof seat.userId !== "string") {
        throw new RouteError("Target seat is not occupied by a speaker.", 400);
      }
      if (seat.userId === roomSnapshot.data()?.hostId || seatNumber === 1) {
        throw new RouteError("The host cannot be muted.", 403);
      }
      if (actorUid === seat.userId) throw new RouteError("Use self microphone control for your own seat.", 400);
      const targetSnapshot = await transaction.get(memberRef(id, seat.userId));
      if (!targetSnapshot.exists) throw new RouteError("Speaker not found.", 404);
      const targetRole = targetSnapshot.data()?.role;
      if (targetRole !== "speaker" && targetRole !== "moderator") {
        throw new RouteError("Target is not a speaker.", 400);
      }
      transaction.update(seatRef(id, seatNumber), { micEnabled: !parsed.data.muted });
      transaction.update(memberRef(id, seat.userId), { micEnabled: !parsed.data.muted });
      addModerationAudit(
        transaction,
        req as RequestContext,
        actorUid,
        "mute_other",
        "party_room_member",
        seat.userId,
        { roomId: id, seatNumber, muted: parsed.data.muted }
      );
    });
    res.json({ ok: true, seatNumber, micEnabled: !parsed.data.muted });
  } catch (error) {
    readError(error, "Unable to update microphone.", res);
  }
});

router.post("/:id/members/:uid/kick", requireAuth, async (req, res: Response) => {
  const parsed = kickSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid kick request." });
    return;
  }
  try {
    const id = routeId(req, "id");
    const targetUid = routeId(req, "uid");
    const actorUid = uidOf(req as AuthedRequest);
    const seats = seatReferences(id);
    await db.runTransaction(async (transaction) => {
      const [roomSnapshot, actorSnapshot, targetSnapshot, pendingRequest, ...seatSnapshots] = await Promise.all([
        transaction.get(roomRef(id)),
        transaction.get(memberRef(id, actorUid)),
        transaction.get(memberRef(id, targetUid)),
        transaction.get(requestRef(id, targetUid)),
        ...seats.map((seat) => transaction.get(seat))
      ]);
      if (!roomSnapshot.exists) throw new RouteError("Party room not found.", 404);
      const actorRole = actorSnapshot.data()?.role;
      assertModerator(actorRole);
      if (actorUid === targetUid) throw new RouteError("You cannot kick yourself.", 400);
      if (!targetSnapshot.exists) throw new RouteError("Room member not found.", 404);
      if (targetUid === roomSnapshot.data()?.hostId || targetSnapshot.data()?.role === "host") {
        throw new RouteError("The host cannot be kicked.", 403);
      }
      const room = roomSnapshot.data() as FirebaseFirestore.DocumentData;
      const wasSeated = seatSnapshots.some((seat) => seat.exists && seat.data()?.userId === targetUid);
      const isListener = targetUid !== room.hostId && !wasSeated;
      const listenerCount = isListener
        ? Math.max(0, (typeof room.listenerCount === "number" ? room.listenerCount : 0) - 1)
        : (typeof room.listenerCount === "number" ? room.listenerCount : 0);
      transaction.delete(memberRef(id, targetUid));
      transaction.update(roomRef(id), { listenerCount, updatedAt: FieldValue.serverTimestamp() });
      for (let index = 0; index < seatSnapshots.length; index += 1) {
        const seat = seatSnapshots[index];
        if (seat.exists && seat.data()?.userId === targetUid) {
          transaction.update(seats[index], {
            status: "empty",
            micEnabled: false,
            userId: FieldValue.delete(),
            userName: FieldValue.delete(),
            joinedAt: FieldValue.delete()
          });
        }
      }
      if (pendingRequest.exists && pendingRequest.data()?.status === "pending") {
        transaction.update(requestRef(id, targetUid), { status: "rejected" });
      }
      if (parsed.data.ban) {
        transaction.set(banRef(id, targetUid), {
          uid: targetUid,
          bannedBy: actorUid,
          reason: parsed.data.reason ?? "",
          createdAt: FieldValue.serverTimestamp()
        });
      }
      addModerationAudit(
        transaction,
        req as RequestContext,
        actorUid,
        "kick",
        "party_room_member",
        targetUid,
        { roomId: id, banned: parsed.data.ban }
      );
    });
    res.json({ ok: true, uid: targetUid, banned: parsed.data.ban });
  } catch (error) {
    readError(error, "Unable to remove room member.", res);
  }
});

router.post("/:id/moderators", requireAuth, async (req, res: Response) => {
  const parsed = z.object({ uid: z.string().trim().min(1).max(128) }).strict().safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid moderator request." });
    return;
  }
  try {
    const id = routeId(req, "id");
    const actorUid = uidOf(req as AuthedRequest);
    const targetUid = parsed.data.uid;
    await db.runTransaction(async (transaction) => {
      const [roomSnapshot, actorSnapshot, targetSnapshot] = await Promise.all([
        transaction.get(roomRef(id)),
        transaction.get(memberRef(id, actorUid)),
        transaction.get(memberRef(id, targetUid))
      ]);
      if (!roomSnapshot.exists) throw new RouteError("Party room not found.", 404);
      if (actorSnapshot.data()?.role !== "host") throw new RouteError("Only the host can appoint moderators.", 403);
      if (!targetSnapshot.exists) throw new RouteError("Room member not found.", 404);
      if (targetSnapshot.data()?.role === "host") throw new RouteError("The host cannot be appointed as a moderator.", 400);
      transaction.update(memberRef(id, targetUid), { role: "moderator" });
      addModerationAudit(
        transaction,
        req as RequestContext,
        actorUid,
        "appoint_moderator",
        "party_room_member",
        targetUid,
        { roomId: id }
      );
    });
    res.json({ ok: true, uid: targetUid, role: "moderator" });
  } catch (error) {
    readError(error, "Unable to appoint moderator.", res);
  }
});

router.post("/:id/invites", requireAuth, async (req, res: Response) => {
  const parsed = z.object({ uid: z.string().trim().min(1).max(128) }).strict().safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid room invite." });
    return;
  }
  try {
    const id = routeId(req, "id");
    const actorUid = uidOf(req as AuthedRequest);
    const targetUid = parsed.data.uid;
    await db.runTransaction(async (transaction) => {
      const [roomSnapshot, actorSnapshot, targetSnapshot] = await Promise.all([
        transaction.get(roomRef(id)),
        transaction.get(memberRef(id, actorUid)),
        transaction.get(db.collection("users").doc(targetUid))
      ]);
      if (!roomSnapshot.exists) throw new RouteError("Party room not found.", 404);
      assertModerator(actorSnapshot.data()?.role);
      if (!targetSnapshot.exists) throw new RouteError("User not found.", 404);
      transaction.set(inviteRef(id, targetUid), {
        uid: targetUid,
        invitedBy: actorUid,
        createdAt: FieldValue.serverTimestamp()
      });
    });
    res.status(201).json({ ok: true, uid: targetUid });
  } catch (error) {
    readError(error, "Unable to invite user.", res);
  }
});

router.post("/:id/close", requireAuth, async (req, res: Response) => {
  try {
    const id = routeId(req, "id");
    const actorUid = uidOf(req as AuthedRequest);
    res.json({ ok: true, ...await closeRoom({ roomId: id, uid: actorUid }) });
  } catch (error) {
    readError(error, "Unable to close party room.", res);
  }
});

export default router;
