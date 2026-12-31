import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { db, FieldValue } from "../lib/firebaseAdmin.js";
import { requireAuth, type AuthedRequest } from "../middleware/auth.js";
import { createRateLimiter } from "../middleware/rateLimit.js";
import type { RequestContext } from "../middleware/requestContext.js";
import {
  closeRoom,
  createRoom,
  findRandomRoom,
  getMyRoom,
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
  constructor(message: string, readonly status: number, readonly code?: string) {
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
      ...("code" in error && error.code ? { code: error.code } : {}),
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

function assertModerator(memberValue: unknown): void {
  const member = memberValue && typeof memberValue === "object"
    ? memberValue as FirebaseFirestore.DocumentData
    : undefined;
  const memberRole = member?.role ?? memberValue;
  if (memberRole !== "host" && memberRole !== "moderator" && member?.actingHost !== true) {
    throw new RouteError("Host or moderator role required.", 403);
  }
}

type ModerationAction =
  | "seat_take"
  | "seat_take_denied"
  | "mute_other"
  | "mute_all"
  | "unmute_other"
  | "kick"
  | "lock"
  | "unlock"
  | "lock_room"
  | "unlock_room"
  | "mic_request_blocked_seat_available"
  | "invite_create"
  | "approve"
  | "reject"
  | "appoint_moderator"
  | "remove_moderator"
  | "accept_invite"
  | "decline_invite"
  | "revoke_invite";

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

function seatIsLocked(seat: FirebaseFirestore.DocumentData): boolean {
  return seat.locked === true || seat.status === "locked";
}

function assertRoomOwner(room: FirebaseFirestore.DocumentData, uid: string, member: unknown, action: string): void {
  const data = member && typeof member === "object"
    ? member as FirebaseFirestore.DocumentData
    : undefined;
  if (room.hostId !== uid && data?.actingHost !== true) {
    throw new RouteError(`Only the host or acting host can ${action}.`, 403);
  }
}

function validInvite(data: FirebaseFirestore.DocumentData | undefined): boolean {
  if (!data || (data.status !== "pending" && data.status !== "accepted")) return false;
  const expiresAt = data.expiresAt instanceof Date
    ? data.expiresAt
    : typeof data.expiresAt?.toDate === "function"
      ? data.expiresAt.toDate()
      : null;
  return expiresAt instanceof Date && expiresAt.getTime() > Date.now();
}

async function resolveInviteTarget(input: {
  uid?: string;
  targetUid?: string;
  targetUsername?: string;
  targetChavodaId?: string;
}): Promise<string> {
  const directUid = input.targetUid ?? input.uid;
  if (directUid) {
    const snapshot = await db.collection("users").doc(directUid).get();
    if (!snapshot.exists) throw new RouteError("User not found.", 404);
    return directUid;
  }
  const lookup = input.targetChavodaId ?? input.targetUsername;
  if (!lookup) throw new RouteError("Provide a Chavoda ID or username.", 400);
  const value = lookup.trim().replace(/^@/, "");
  const matches = await Promise.all([
    db.collection("users").where("username", "==", value).limit(2).get(),
    db.collection("users").where("username", "==", value.toLowerCase()).limit(2).get(),
    ...(input.targetChavodaId ? [db.collection("users").where("chavodaId", "==", value).limit(2).get()] : [])
  ]);
  const target = matches.flatMap((result) => result.docs)[0];
  if (target) return target.id;
  if (input.targetChavodaId) {
    const byId = await db.collection("users").doc(value).get();
    if (byId.exists) return value;
  }
  throw new RouteError("User not found.", 404);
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
  visibility: z.enum(["public", "locked"]).optional(),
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
  if (value.type === "private" && value.visibility === "public") {
    context.addIssue({ code: "custom", path: ["visibility"], message: "Private rooms must have locked visibility." });
  }
  if (value.type === "password" && value.visibility === "locked") {
    context.addIssue({ code: "custom", path: ["visibility"], message: "Password rooms must have public visibility." });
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
    const category = req.query.category === undefined
      ? undefined
      : z.enum(roomCategories).safeParse(req.query.category);
    if (category && !category.success) throw new RouteError("Invalid room category.", 400);
    const excludeMine = req.query.excludeMine === undefined || req.query.excludeMine === "true";
    if (req.query.excludeMine !== undefined && req.query.excludeMine !== "true" && req.query.excludeMine !== "false") {
      throw new RouteError("Invalid excludeMine value.", 400);
    }
    res.json(await listRooms({
      uid: uidOf(req as AuthedRequest),
      limit,
      cursor,
      ...(category && category.success ? { category: category.data } : {}),
      excludeMine
    }));
  } catch (error) {
    readError(error, "Unable to retrieve party rooms.", res);
  }
});

router.get("/mine", requireAuth, async (req, res: Response) => {
  try {
    res.json(await getMyRoom(uidOf(req as AuthedRequest)));
  } catch (error) {
    readError(error, "Unable to retrieve your party room.", res);
  }
});

router.get("/invites/me", requireAuth, async (req, res: Response) => {
  try {
    const uid = uidOf(req as AuthedRequest);
    const snapshot = await db.collectionGroup("invites")
      .where("uid", "==", uid)
      .where("status", "==", "pending")
      .where("expiresAt", ">", new Date())
      .orderBy("expiresAt", "asc")
      .limit(50)
      .get();
    const inviteRooms = await Promise.all(snapshot.docs.map(async (document) => {
      const parts = document.ref.path.split("/");
      if (parts.length !== 4 || parts[0] !== "rooms" || parts[2] !== "invites") return null;
      const roomId = parts[1];
      const roomSnapshot = await roomRef(roomId).get();
      if (!roomSnapshot.exists || roomSnapshot.data()?.isLive !== true || !validInvite(document.data())) return null;
      const room = roomSnapshot.data()!;
      return {
        roomId,
        roomName: typeof room.name === "string" ? room.name : "Party Room",
        hostId: typeof room.hostId === "string" ? room.hostId : "",
        hostName: typeof room.hostName === "string" ? room.hostName : "Host",
        expiresAt: document.data().expiresAt
      };
    }));
    res.json({ invites: inviteRooms.filter((invite) => invite !== null) });
  } catch (error) {
    readError(error, "Unable to retrieve room invitations.", res);
  }
});

const randomRoomHandler = async (req: Request, res: Response) => {
  const filters = req.method === "POST" ? req.body : req.query;
  const parsed = z.object({
    category: z.enum(roomCategories).optional(),
    minAge: z.coerce.number().int().min(13).max(100).optional(),
    maxAge: z.coerce.number().int().min(13).max(100).optional(),
    minSpeakers: z.coerce.number().int().min(1).max(SEAT_COUNT).optional(),
    maxSpeakers: z.coerce.number().int().min(1).max(SEAT_COUNT).optional()
  }).strict().safeParse(filters);
  if (!parsed.success || (
    parsed.data.minAge !== undefined && parsed.data.maxAge !== undefined && parsed.data.minAge > parsed.data.maxAge
  ) || (
    parsed.data.minSpeakers !== undefined && parsed.data.maxSpeakers !== undefined && parsed.data.minSpeakers > parsed.data.maxSpeakers
  )) {
    res.status(400).json({ error: "Invalid random room filters." });
    return;
  }
  try {
    res.json(await findRandomRoom({ uid: uidOf(req as AuthedRequest), ...parsed.data }));
  } catch (error) {
    readError(error, "Unable to find a random party room.", res);
  }
};

router.get("/random", requireAuth, randomRoomHandler);
router.post("/random", requireAuth, randomRoomHandler);

router.get("/:id", requireAuth, async (req, res: Response) => {
  try {
    const id = routeId(req, "id");
    const uid = uidOf(req as AuthedRequest);
    const detail = await getRoom({ roomId: id, uid });
    const currentMember = detail.members.find((member) => member.uid === uid);
    const requests = currentMember?.role === "host"
      || currentMember?.role === "moderator"
      || currentMember?.actingHost === true
      ? await roomRef(id).collection("micRequests").where("status", "==", "pending").orderBy("requestedAt", "asc").get()
      : null;
    res.json({ ...detail, micRequests: requests?.docs.map((document) => document.data()) ?? [] });
  } catch (error) {
    readError(error, "Unable to retrieve party room.", res);
  }
});

router.post("/:id/lock", requireAuth, async (req, res: Response) => {
  const parsed = lockSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Expected a locked boolean." });
    return;
  }
  try {
    const id = routeId(req, "id");
    const actorUid = uidOf(req as AuthedRequest);
    await db.runTransaction(async (transaction) => {
      const [roomSnapshot, actorSnapshot] = await Promise.all([
        transaction.get(roomRef(id)),
        transaction.get(memberRef(id, actorUid))
      ]);
      if (!roomSnapshot.exists) throw new RouteError("Party room not found.", 404);
      assertRoomOwner(roomSnapshot.data() as FirebaseFirestore.DocumentData, actorUid, actorSnapshot.data(), "lock this room");
      const room = roomSnapshot.data() as FirebaseFirestore.DocumentData;
      transaction.update(roomRef(id), {
        visibility: parsed.data.locked ? "locked" : "public",
        ...(parsed.data.locked || room.type !== "private" ? {} : { type: "public" }),
        updatedAt: FieldValue.serverTimestamp()
      });
      addModerationAudit(
        transaction,
        req as RequestContext,
        actorUid,
        parsed.data.locked ? "lock_room" : "unlock_room",
        "party_room",
        id,
        { roomId: id, locked: parsed.data.locked }
      );
    });
    res.json({ ok: true, roomId: id, visibility: parsed.data.locked ? "locked" : "public" });
  } catch (error) {
    readError(error, "Unable to update room visibility.", res);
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
      requestId: (req as RequestContext).requestId,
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

router.post("/:id/seats/:seatNumber/take", requireAuth, async (req, res: Response) => {
  const id = routeId(req, "id");
  let seatNumber: number;
  try {
    seatNumber = parseSeatNumber(routeId(req, "seatNumber"));
  } catch (error) {
    readError(error, "Unable to take microphone seat.", res);
    return;
  }
  const actorUid = uidOf(req as AuthedRequest);
  try {
    const seats = seatReferences(id);
    const result = await db.runTransaction(async (transaction) => {
      const [roomSnapshot, memberSnapshot, banSnapshot, micRequestSnapshot, ...seatSnapshots] = await Promise.all([
        transaction.get(roomRef(id)),
        transaction.get(memberRef(id, actorUid)),
        transaction.get(banRef(id, actorUid)),
        transaction.get(requestRef(id, actorUid)),
        ...seats.map((seat) => transaction.get(seat))
      ]);
      if (!roomSnapshot.exists) throw new RouteError("Party room not found.", 404, "ROOM_NOT_FOUND");
      assertOpenRoom(roomSnapshot.data() as FirebaseFirestore.DocumentData);
      if (!memberSnapshot.exists) throw new RouteError("Join the room before taking a seat.", 403, "NOT_ROOM_MEMBER");
      if (banSnapshot.exists) throw new RouteError("You are banned from this room.", 403, "ROOM_BANNED");
      const seatIndex = seatNumber - 1;
      const targetSeat = seatSnapshots[seatIndex];
      if (!targetSeat.exists) throw new RouteError("Seat not found.", 404, "SEAT_NOT_FOUND");
      const currentSeatIndex = seatSnapshots.findIndex((seat) =>
        seat.exists && seat.data()?.status === "occupied" && seat.data()?.userId === actorUid
      );
      if (currentSeatIndex === seatIndex) {
        return { seatNumber, role: memberSnapshot.data()?.role, alreadyTaken: true };
      }
      if (currentSeatIndex >= 0) {
        throw new RouteError("You already occupy a microphone seat.", 409, "ALREADY_SEATED");
      }
      const room = roomSnapshot.data() as FirebaseFirestore.DocumentData;
      const member = memberSnapshot.data() as FirebaseFirestore.DocumentData;
      const isOwner = room.hostId === actorUid;
      const seat = targetSeat.data() as FirebaseFirestore.DocumentData;
      if (seatNumber === 1 && !isOwner) {
        throw new RouteError("Only the room host can take seat 1.", 403, "HOST_SEAT_ONLY");
      }
      if (seat.status === "occupied") throw new RouteError("This seat is occupied.", 409, "SEAT_OCCUPIED");
      if (seatIsLocked(seat) && !isOwner) {
        throw new RouteError("This seat is locked.", 403, "SEAT_LOCKED");
      }
      transaction.update(seats[seatIndex], {
        seatNumber,
        userId: actorUid,
        userName: member.userName ?? "Chavoda User",
        status: "occupied",
        locked: false,
        micEnabled: true,
        joinedAt: FieldValue.serverTimestamp()
      });
      transaction.update(memberRef(id, actorUid), {
        role: member.role === "listener" ? "speaker" : member.role,
        micEnabled: true
      });
      if (micRequestSnapshot.exists && micRequestSnapshot.data()?.status === "pending") {
        transaction.delete(requestRef(id, actorUid));
      }
      if (member.role !== "host") {
        transaction.update(roomRef(id), {
          listenerCount: Math.max(0, (typeof room.listenerCount === "number" ? room.listenerCount : 0) - 1),
          updatedAt: FieldValue.serverTimestamp()
        });
      }
      addModerationAudit(
        transaction,
        req as RequestContext,
        actorUid,
        "seat_take",
        "party_room_seat",
        `${id}:${seatNumber}`,
        { roomId: id, seatNumber }
      );
      return {
        seatNumber,
        role: member.role === "listener" ? "speaker" : member.role,
        alreadyTaken: false
      };
    });
    res.json({ ok: true, ...result });
  } catch (error) {
    if (error instanceof RouteError && error.status !== 404) {
      const log = db.collection("audit_logs").doc();
      try {
        await log.set({
          id: log.id,
          actorUid,
          action: "seat_take_denied",
          targetType: "party_room_seat",
          targetId: `${id}:${seatNumber}`,
          metadata: { roomId: id, seatNumber, reason: error.code ?? error.message },
          requestId: (req as RequestContext).requestId,
          createdAt: FieldValue.serverTimestamp()
        });
      } catch (auditError) {
        readError(auditError, "Unable to record seat-take audit.", res);
        return;
      }
    }
    readError(error, "Unable to take microphone seat.", res);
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
      const seatAvailable = seatSnapshots.slice(1).some((seat) =>
        seat.exists && seat.data()?.status === "empty" && !seatIsLocked(seat.data()!)
      );
      if (seatAvailable) {
        addModerationAudit(
          transaction,
          req as RequestContext,
          uid,
          "mic_request_blocked_seat_available",
          "party_room",
          id,
          { roomId: id }
        );
        return { blocked: true as const };
      }
      if (requestSnapshot.exists && requestSnapshot.data()?.status === "pending") {
        return { request: requestSnapshot.data(), queued: true, alreadyRequested: true };
      }
      const micRequest = {
        uid,
        userName: name,
        status: "pending",
        requestedAt: FieldValue.serverTimestamp()
      };
      transaction.set(request, micRequest);
      return { request: micRequest, queued: true, alreadyRequested: false };
    });
    if ("blocked" in result) {
      res.status(409).json({
        error: "Take an available microphone seat instead of requesting one.",
        code: "SEAT_AVAILABLE"
      });
      return;
    }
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
      assertModerator(actorSnapshot.data());
      assertOpenRoom(roomSnapshot.data() as FirebaseFirestore.DocumentData);
      if (banSnapshot.exists) throw new RouteError("User is banned from this room.", 403);
      if (!targetSnapshot.exists) throw new RouteError("Room member not found.", 404);
      if (targetSnapshot.data()?.role !== "listener") throw new RouteError("Target is not a listener.", 400);
      if (!micRequestSnapshot.exists || micRequestSnapshot.data()?.status !== "pending") {
        throw new RouteError("No pending microphone request.", 400);
      }
      const freeSeatIndex = seatSnapshots.findIndex((seat, index) =>
        index > 0
        && seat.exists
        && seat.data()?.status === "empty"
        && !seatIsLocked(seat.data()!)
      );
      if (freeSeatIndex < 0) throw new RouteError("All microphone seats are occupied or locked.", 409);
      const seatNumber = freeSeatIndex + 1;
      transaction.update(seats[freeSeatIndex], {
        seatNumber,
        userId: targetUid,
        userName: micRequestSnapshot.data()?.userName ?? "Chavoda User",
        status: "occupied",
        locked: false,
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
      assertModerator(actorSnapshot.data());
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
    const status = await db.runTransaction(async (transaction) => {
      const [roomSnapshot, actorSnapshot, seatSnapshot] = await Promise.all([
        transaction.get(roomRef(id)),
        transaction.get(memberRef(id, actorUid)),
        transaction.get(seatRef(id, seatNumber))
      ]);
      if (!roomSnapshot.exists) throw new RouteError("Party room not found.", 404);
      assertModerator(actorSnapshot.data());
      if (!seatSnapshot.exists) throw new RouteError("Seat not found.", 404);
      const seat = seatSnapshot.data() as FirebaseFirestore.DocumentData;
      if (seatNumber === 1 && parsed.data.locked) throw new RouteError("The host seat cannot be locked.", 400);
      const occupied = seat.status === "occupied";
      transaction.update(seatRef(id, seatNumber), {
        status: occupied ? "occupied" : parsed.data.locked ? "locked" : "empty",
        locked: parsed.data.locked,
        ...(occupied ? {} : { micEnabled: false })
      });
      addModerationAudit(
        transaction,
        req as RequestContext,
        actorUid,
        parsed.data.locked ? "lock" : "unlock",
        "party_room_seat",
        `${id}:${seatNumber}`,
        { roomId: id, seatNumber, locked: parsed.data.locked }
      );
      return occupied ? "occupied" : parsed.data.locked ? "locked" : "empty";
    });
    res.json({ ok: true, seatNumber, status });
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
      assertModerator(actorSnapshot.data());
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
      if (targetRole !== "speaker") {
        throw new RouteError("Target is not a speaker.", 400);
      }
      transaction.update(seatRef(id, seatNumber), { micEnabled: !parsed.data.muted });
      transaction.update(memberRef(id, seat.userId), { micEnabled: !parsed.data.muted });
      addModerationAudit(
        transaction,
        req as RequestContext,
        actorUid,
        parsed.data.muted ? "mute_other" : "unmute_other",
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

router.post("/:id/seats/mute-all", requireAuth, async (req, res: Response) => {
  try {
    const id = routeId(req, "id");
    const actorUid = uidOf(req as AuthedRequest);
    const mutedCount = await db.runTransaction(async (transaction) => {
      const [roomSnapshot, actorSnapshot, ...seatSnapshots] = await Promise.all([
        transaction.get(roomRef(id)),
        transaction.get(memberRef(id, actorUid)),
        ...seatReferences(id).map((seat) => transaction.get(seat))
      ]);
      if (!roomSnapshot.exists) throw new RouteError("Party room not found.", 404);
      assertModerator(actorSnapshot.data());
      const hostId = roomSnapshot.data()?.hostId;
      const targets = seatSnapshots
        .map((snapshot, index) => ({ snapshot, seatNumber: index + 1 }))
        .filter(({ snapshot, seatNumber }) =>
          snapshot.exists
          && snapshot.data()?.status === "occupied"
          && typeof snapshot.data()?.userId === "string"
          && snapshot.data()?.userId !== hostId
          && seatNumber !== 1
        );
      let count = 0;
      for (const { snapshot, seatNumber } of targets) {
        const seat = snapshot.data() as FirebaseFirestore.DocumentData;
        const targetSnapshot = await transaction.get(memberRef(id, seat.userId));
        if (!targetSnapshot.exists || targetSnapshot.data()?.role !== "speaker") continue;
        transaction.update(seatRef(id, seatNumber), { micEnabled: false });
        transaction.update(memberRef(id, seat.userId), { micEnabled: false });
        count += 1;
      }
      addModerationAudit(
        transaction,
        req as RequestContext,
        actorUid,
        "mute_all",
        "party_room",
        id,
        { roomId: id, mutedCount: count }
      );
      return count;
    });
    res.json({ ok: true, mutedCount });
  } catch (error) {
    readError(error, "Unable to mute all speakers.", res);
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
      assertModerator(actorSnapshot.data());
      if (actorUid === targetUid) throw new RouteError("You cannot kick yourself.", 400);
      if (!targetSnapshot.exists) throw new RouteError("Room member not found.", 404);
      if (targetUid === roomSnapshot.data()?.hostId || targetSnapshot.data()?.role === "host") {
        throw new RouteError("The host cannot be kicked.", 403);
      }
      const room = roomSnapshot.data() as FirebaseFirestore.DocumentData;
      const needsHostHandoff = targetSnapshot.data()?.actingHost === true;
      const moderatorSnapshot = needsHostHandoff
        ? await transaction.get(roomRef(id).collection("members").where("role", "==", "moderator"))
        : null;
      const nextActingHost = moderatorSnapshot?.docs
        .filter((document) => document.id !== targetUid)
        .sort((left, right) => {
          const leftData = left.data();
          const rightData = right.data();
          const leftTime = leftData.appointedAt?.toMillis?.() ?? leftData.joinedAt?.toMillis?.() ?? 0;
          const rightTime = rightData.appointedAt?.toMillis?.() ?? rightData.joinedAt?.toMillis?.() ?? 0;
          return leftTime - rightTime;
        })
        .find((document) => document.data()?.appointedBy === room.hostId)
        ?? moderatorSnapshot?.docs.find((document) => document.id !== targetUid);
      const wasSeated = seatSnapshots.some((seat) => seat.exists && seat.data()?.userId === targetUid);
      const isListener = targetUid !== room.hostId && !wasSeated;
      const listenerCount = isListener
        ? Math.max(0, (typeof room.listenerCount === "number" ? room.listenerCount : 0) - 1)
        : (typeof room.listenerCount === "number" ? room.listenerCount : 0);
      transaction.delete(memberRef(id, targetUid));
      transaction.update(roomRef(id), {
        listenerCount,
        ...(needsHostHandoff
          ? { actingHostUid: nextActingHost?.id ?? FieldValue.delete() }
          : {}),
        updatedAt: FieldValue.serverTimestamp()
      });
      if (needsHostHandoff) {
        for (const moderator of moderatorSnapshot?.docs ?? []) {
          if (moderator.id !== targetUid && moderator.data()?.actingHost === true) {
            transaction.update(moderator.ref, { actingHost: moderator.id === nextActingHost?.id });
          }
        }
        if (nextActingHost && nextActingHost.data()?.actingHost !== true) {
          transaction.update(nextActingHost.ref, { actingHost: true });
        }
      }
      for (let index = 0; index < seatSnapshots.length; index += 1) {
        const seat = seatSnapshots[index];
        if (seat.exists && seat.data()?.userId === targetUid) {
          const locked = seat.data()?.locked === true;
          transaction.update(seats[index], {
            status: locked ? "locked" : "empty",
            micEnabled: false,
            locked,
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
      assertRoomOwner(roomSnapshot.data() as FirebaseFirestore.DocumentData, actorUid, actorSnapshot.data(), "appoint moderators");
      if (!targetSnapshot.exists) throw new RouteError("Room member not found.", 404);
      if (targetUid === actorUid || targetSnapshot.data()?.role === "host") {
        throw new RouteError("The host or acting host cannot appoint themselves as a moderator.", 400);
      }
      transaction.update(memberRef(id, targetUid), {
        role: "moderator",
        actingHost: false,
        appointedBy: actorUid,
        appointedAt: FieldValue.serverTimestamp()
      });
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

router.delete("/:id/moderators/:uid", requireAuth, async (req, res: Response) => {
  try {
    const id = routeId(req, "id");
    const actorUid = uidOf(req as AuthedRequest);
    const targetUid = routeId(req, "uid");
    const role = await db.runTransaction(async (transaction) => {
      const seatReferences = Array.from({ length: 10 }, (_, index) =>
        roomRef(id).collection("seats").doc(String(index + 1))
      );
      const [roomSnapshot, actorSnapshot, targetSnapshot, ...seatSnapshots] = await Promise.all([
        transaction.get(roomRef(id)),
        transaction.get(memberRef(id, actorUid)),
        transaction.get(memberRef(id, targetUid)),
        ...seatReferences.map((reference) => transaction.get(reference))
      ]);
      if (!roomSnapshot.exists) throw new RouteError("Party room not found.", 404);
      const room = roomSnapshot.data() as FirebaseFirestore.DocumentData;
      if (room.hostId !== actorUid || actorSnapshot.data()?.role !== "host") {
        throw new RouteError("Only the room host can remove moderators.", 403);
      }
      if (!targetSnapshot.exists) throw new RouteError("Room member not found.", 404);
      if (targetUid === actorUid || targetUid === room.hostId) {
        throw new RouteError("The host cannot be removed as a moderator.", 400);
      }
      const target = targetSnapshot.data() as FirebaseFirestore.DocumentData;
      if (target.role !== "moderator") {
        throw new RouteError("Target is not a moderator.", 400);
      }
      const isSeated = seatSnapshots.some((seat) => seat.exists && seat.data()?.userId === targetUid);
      const nextRole = isSeated ? "speaker" : "listener";
      transaction.update(memberRef(id, targetUid), {
        role: nextRole,
        actingHost: false,
        appointedBy: FieldValue.delete(),
        appointedAt: FieldValue.delete()
      });
      if (room.actingHostUid === targetUid) {
        transaction.update(roomRef(id), {
          actingHostUid: FieldValue.delete(),
          updatedAt: FieldValue.serverTimestamp()
        });
      }
      addModerationAudit(
        transaction,
        req as RequestContext,
        actorUid,
        "remove_moderator",
        "party_room_member",
        targetUid,
        { roomId: id }
      );
      return nextRole;
    });
    res.json({ ok: true, uid: targetUid, role });
  } catch (error) {
    readError(error, "Unable to remove moderator.", res);
  }
});

router.get("/:id/invites", requireAuth, async (req, res: Response) => {
  try {
    const id = routeId(req, "id");
    const actorUid = uidOf(req as AuthedRequest);
    const [roomSnapshot, actorSnapshot] = await Promise.all([
      roomRef(id).get(),
      memberRef(id, actorUid).get()
    ]);
    if (!roomSnapshot.exists) throw new RouteError("Party room not found.", 404);
    assertModerator(actorSnapshot.data());
    const snapshot = await roomRef(id).collection("invites").get();
    res.json({
      invites: snapshot.docs
        .filter((document) => {
          const invite = document.data();
          return (invite.status === "pending" || invite.status === "accepted") && validInvite(invite);
        })
        .map((document) => ({ uid: document.id, ...document.data() }))
    });
  } catch (error) {
    readError(error, "Unable to retrieve room invitations.", res);
  }
});

router.post("/:id/invites", requireAuth, async (req, res: Response) => {
  const parsed = z.object({
    uid: z.string().trim().min(1).max(128).optional(),
    targetUid: z.string().trim().min(1).max(128).optional(),
    targetUsername: z.string().trim().min(1).max(80).optional(),
    targetChavodaId: z.string().trim().min(1).max(128).optional()
  }).strict().refine((value) => Boolean(value.uid || value.targetUid || value.targetUsername || value.targetChavodaId))
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid room invite." });
    return;
  }
  try {
    const id = routeId(req, "id");
    const actorUid = uidOf(req as AuthedRequest);
    const [existingRoom, existingActor] = await Promise.all([
      roomRef(id).get(),
      memberRef(id, actorUid).get()
    ]);
    if (!existingRoom.exists) throw new RouteError("Party room not found.", 404);
    assertModerator(existingActor.data());
    const targetUid = await resolveInviteTarget(parsed.data);
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
    const context = req as RequestContext;
    await db.runTransaction(async (transaction) => {
      const [roomSnapshot, actorSnapshot, targetSnapshot, targetMemberSnapshot] = await Promise.all([
        transaction.get(roomRef(id)),
        transaction.get(memberRef(id, actorUid)),
        transaction.get(db.collection("users").doc(targetUid)),
        transaction.get(memberRef(id, targetUid))
      ]);
      if (!roomSnapshot.exists) throw new RouteError("Party room not found.", 404);
      assertModerator(actorSnapshot.data());
      assertOpenRoom(roomSnapshot.data()!);
      if (!targetSnapshot.exists) throw new RouteError("User not found.", 404);
      if (targetUid === actorUid || targetUid === roomSnapshot.data()?.hostId || targetMemberSnapshot.exists) {
        throw new RouteError("User is already in this room or cannot be invited.", 400);
      }
      const notificationReference = db.collection("notifications").doc(targetUid).collection("items").doc();
      transaction.set(inviteRef(id, targetUid), {
        uid: targetUid,
        invitedBy: actorUid,
        status: "pending",
        createdAt: FieldValue.serverTimestamp(),
        expiresAt
      });
      transaction.set(notificationReference, {
        id: notificationReference.id,
        userId: targetUid,
        type: "room_invite",
        title: `Undangan Party Room: ${roomSnapshot.data()?.name ?? "Party Room"}`,
        body: `${roomSnapshot.data()?.hostName ?? "Host"} mengundangmu ke room.`,
        data: {
          roomId: id,
          roomName: roomSnapshot.data()?.name ?? "Party Room",
          invitedBy: actorUid,
          hostName: roomSnapshot.data()?.hostName ?? "Host"
        },
        read: false,
        createdAt: FieldValue.serverTimestamp()
      });
      addModerationAudit(transaction, context, actorUid, "invite_create", "party_room_invite", `${id}:${targetUid}`, {
        roomId: id,
        targetUid,
        expiresAt: expiresAt.toISOString()
      });
    });
    res.status(201).json({ ok: true, uid: targetUid, status: "pending", expiresAt });
  } catch (error) {
    readError(error, "Unable to invite user.", res);
  }
});

router.post("/:id/invites/accept", requireAuth, async (req, res: Response) => {
  try {
    const id = routeId(req, "id");
    const uid = uidOf(req as AuthedRequest);
    const outcome = await db.runTransaction(async (transaction) => {
      const [roomSnapshot, inviteSnapshot] = await Promise.all([
        transaction.get(roomRef(id)),
        transaction.get(inviteRef(id, uid))
      ]);
      if (!roomSnapshot.exists) throw new RouteError("Party room not found.", 404);
      assertOpenRoom(roomSnapshot.data()!);
      if (!inviteSnapshot.exists) throw new RouteError("Room invitation not found.", 404);
      const invite = inviteSnapshot.data()!;
      if (invite.status === "accepted" && validInvite(invite)) return "accepted";
      if (!validInvite(invite)) {
        if (invite.status === "pending") transaction.update(inviteRef(id, uid), { status: "expired" });
        return "expired";
      }
      if (invite.status !== "pending") throw new RouteError("This invitation is no longer available.", 409);
      transaction.update(inviteRef(id, uid), { status: "accepted", acceptedAt: FieldValue.serverTimestamp() });
      addModerationAudit(transaction, req as RequestContext, uid, "accept_invite", "party_room_invite", `${id}:${uid}`, { roomId: id });
      return "accepted";
    });
    if (outcome === "expired") throw new RouteError("Room invitation has expired.", 410, "ROOM_INVITE_EXPIRED");
    res.json({ ok: true, roomId: id, status: "accepted" });
  } catch (error) {
    readError(error, "Unable to accept room invitation.", res);
  }
});

router.post("/:id/invites/decline", requireAuth, async (req, res: Response) => {
  try {
    const id = routeId(req, "id");
    const uid = uidOf(req as AuthedRequest);
    const outcome = await db.runTransaction(async (transaction) => {
      const inviteReference = inviteRef(id, uid);
      const [roomSnapshot, inviteSnapshot] = await Promise.all([
        transaction.get(roomRef(id)),
        transaction.get(inviteReference)
      ]);
      if (!roomSnapshot.exists) throw new RouteError("Party room not found.", 404);
      if (!inviteSnapshot.exists) throw new RouteError("Room invitation not found.", 404);
      const invite = inviteSnapshot.data()!;
      if (invite.status === "declined") return "declined";
      if (!validInvite(invite)) {
        if (invite.status === "pending") transaction.update(inviteReference, { status: "expired" });
        return "expired";
      }
      if (invite.status !== "pending") throw new RouteError("This invitation can no longer be declined.", 409);
      transaction.update(inviteReference, { status: "declined", declinedAt: FieldValue.serverTimestamp() });
      addModerationAudit(transaction, req as RequestContext, uid, "decline_invite", "party_room_invite", `${id}:${uid}`, { roomId: id });
      return "declined";
    });
    if (outcome === "expired") throw new RouteError("Room invitation has expired.", 410, "ROOM_INVITE_EXPIRED");
    res.json({ ok: true, roomId: id, status: "declined" });
  } catch (error) {
    readError(error, "Unable to decline room invitation.", res);
  }
});

router.post("/:id/invites/:uid/revoke", requireAuth, async (req, res: Response) => {
  try {
    const id = routeId(req, "id");
    const actorUid = uidOf(req as AuthedRequest);
    const targetUid = routeId(req, "uid");
    await db.runTransaction(async (transaction) => {
      const reference = inviteRef(id, targetUid);
      const [roomSnapshot, actorSnapshot, inviteSnapshot] = await Promise.all([
        transaction.get(roomRef(id)),
        transaction.get(memberRef(id, actorUid)),
        transaction.get(reference)
      ]);
      if (!roomSnapshot.exists) throw new RouteError("Party room not found.", 404);
      assertModerator(actorSnapshot.data());
      if (!inviteSnapshot.exists) throw new RouteError("Room invitation not found.", 404);
      if (inviteSnapshot.data()?.status !== "pending" && inviteSnapshot.data()?.status !== "accepted") {
        throw new RouteError("Room invitation is no longer active.", 400);
      }
      transaction.update(reference, { status: "revoked", revokedAt: FieldValue.serverTimestamp(), revokedBy: actorUid });
      const notificationReference = db.collection("notifications").doc(targetUid).collection("items").doc();
      transaction.set(notificationReference, {
        id: notificationReference.id,
        userId: targetUid,
        type: "room_invite_revoked",
        title: "Undangan Party Room dibatalkan",
        body: `${roomSnapshot.data()?.hostName ?? "Host"} membatalkan undangan ke ${roomSnapshot.data()?.name ?? "Party Room"}.`,
        data: { roomId: id, roomName: roomSnapshot.data()?.name ?? "Party Room" },
        read: false,
        createdAt: FieldValue.serverTimestamp()
      });
      addModerationAudit(transaction, req as RequestContext, actorUid, "revoke_invite", "party_room_invite", `${id}:${targetUid}`, {
        roomId: id,
        targetUid
      });
    });
    res.json({ ok: true, uid: targetUid, status: "revoked" });
  } catch (error) {
    readError(error, "Unable to revoke room invitation.", res);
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
