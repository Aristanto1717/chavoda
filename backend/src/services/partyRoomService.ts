import { randomBytes, scrypt as scryptCallback, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { z } from "zod";
import { db, FieldValue } from "../lib/firebaseAdmin.js";
import { writeAuditLog } from "./auditService.js";

const scrypt = promisify(scryptCallback);
const SEAT_COUNT = 10;
const categories = ["musik", "game", "ngobrol", "edukasi", "lainnya"] as const;
const roomTypes = ["public", "private", "password"] as const;

export class PartyRoomServiceError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly roomId?: string,
    readonly code?: string
  ) {
    super(message);
    this.name = "PartyRoomServiceError";
  }
}

export interface CreateRoomInput {
  hostId: string;
  hostName: string;
  name: string;
  description: string;
  category: (typeof categories)[number];
  type: (typeof roomTypes)[number];
  visibility?: "public" | "locked";
  password?: string;
  rules?: string;
  welcomeMessage?: string;
}

const createRoomSchema = z.object({
  hostId: z.string().trim().min(1).max(128),
  hostName: z.string().trim().min(1).max(80),
  name: z.string().trim().min(1).max(80),
  description: z.string().trim().max(300),
  category: z.enum(categories),
  type: z.enum(roomTypes),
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

function roomRef(roomId: string) {
  return db.collection("rooms").doc(roomId);
}

function hostRoomLockRef(hostId: string) {
  return db.collection("party_room_host_locks").doc(hostId);
}

function memberRef(roomId: string, uid: string) {
  return roomRef(roomId).collection("members").doc(uid);
}

function inviteRef(roomId: string, uid: string) {
  return roomRef(roomId).collection("invites").doc(uid);
}

function banRef(roomId: string, uid: string) {
  return roomRef(roomId).collection("bans").doc(uid);
}

function seatRefs(roomId: string) {
  return Array.from({ length: SEAT_COUNT }, (_, index) =>
    roomRef(roomId).collection("seats").doc(String(index + 1))
  );
}

function sanitizeRoom(id: string, data: FirebaseFirestore.DocumentData) {
  const { passwordHash: _passwordHash, ...room } = data;
  return { id, ...room, visibility: roomVisibility(data) };
}

function roomVisibility(room: FirebaseFirestore.DocumentData): "public" | "locked" {
  if (room.visibility === "locked" || room.type === "private") return "locked";
  return "public";
}

function seatIsLocked(seat: FirebaseFirestore.DocumentData): boolean {
  return seat.locked === true || seat.status === "locked";
}

function inviteIsValid(invite: FirebaseFirestore.DocumentData | undefined): boolean {
  if (!invite || (invite.status !== "pending" && invite.status !== "accepted")) return false;
  const expiry = invite.expiresAt instanceof Date
    ? invite.expiresAt
    : typeof invite.expiresAt?.toDate === "function"
      ? invite.expiresAt.toDate()
      : null;
  return expiry instanceof Date && expiry.getTime() > Date.now();
}

function assertOpenRoom(room: FirebaseFirestore.DocumentData): void {
  if (room.isLive !== true) throw new PartyRoomServiceError("Room is closed.", 409);
}

async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16).toString("hex");
  const hash = await scrypt(password, salt, 64) as Buffer;
  return `${salt}:${hash.toString("hex")}`;
}

async function passwordMatches(password: string, passwordHash: unknown): Promise<boolean> {
  if (typeof passwordHash !== "string") return false;
  const [salt, storedHash] = passwordHash.split(":");
  if (!salt || !storedHash || !/^[a-f0-9]{32}$/.test(salt) || !/^[a-f0-9]{128}$/.test(storedHash)) {
    return false;
  }
  const expected = Buffer.from(storedHash, "hex");
  const actual = await scrypt(password, salt, expected.length) as Buffer;
  return timingSafeEqual(expected, actual);
}

export async function createRoom(input: CreateRoomInput): Promise<{ roomId: string }> {
  const parsed = createRoomSchema.safeParse(input);
  if (!parsed.success) {
    throw new PartyRoomServiceError("Invalid party room input.", 400);
  }
  const data = parsed.data;
  const visibility = data.visibility ?? (data.type === "private" ? "locked" : "public");
  const reference = db.collection("rooms").doc();
  const now = FieldValue.serverTimestamp();
  const passwordHash = data.type === "password" ? await hashPassword(data.password ?? "") : undefined;
  const room = {
    id: reference.id,
    name: data.name,
    description: data.description,
    category: data.category,
    type: data.type === "private" ? "public" : data.type,
    visibility,
    ...(passwordHash ? { passwordHash } : {}),
    hostId: data.hostId,
    hostName: data.hostName,
    seatCount: SEAT_COUNT,
    listenerCount: 0,
    isLive: true,
    rules: data.rules ?? "",
    welcomeMessage: data.welcomeMessage ?? "",
    createdAt: now,
    updatedAt: now
  };
  const seats = seatRefs(reference.id);
  const activeRoomsQuery = db.collection("rooms")
    .where("hostId", "==", data.hostId)
    .where("isLive", "==", true)
    .limit(1);

  try {
    await db.runTransaction(async (transaction) => {
      const [hostLockSnapshot, activeRoomsSnapshot] = await Promise.all([
        transaction.get(hostRoomLockRef(data.hostId)),
        transaction.get(activeRoomsQuery)
      ]);
      const lockedRoomId = hostLockSnapshot.data()?.roomId;
      const activeRoomId = activeRoomsSnapshot.docs[0]?.id
        ?? (typeof lockedRoomId === "string" ? lockedRoomId : undefined);
      if (activeRoomId) {
        throw new PartyRoomServiceError(
          "Kamu masih memiliki room aktif. Tutup room sebelumnya terlebih dahulu.",
          409,
          activeRoomId
        );
      }
      if (hostLockSnapshot.exists) {
        throw new PartyRoomServiceError(
          "Kamu masih memiliki room aktif. Tutup room sebelumnya terlebih dahulu.",
          409
        );
      }
      transaction.create(hostRoomLockRef(data.hostId), {
        roomId: reference.id,
        createdAt: now
      });
      transaction.set(reference, room);
      transaction.set(memberRef(reference.id, data.hostId), {
        uid: data.hostId,
        userName: data.hostName,
        role: "host",
        micEnabled: true,
        joinedAt: now
      });
      for (let index = 0; index < seats.length; index += 1) {
        const seatNumber = index + 1;
        transaction.set(seats[index], {
          seatNumber,
          ...(seatNumber === 1 ? { userId: data.hostId, userName: data.hostName } : {}),
          status: seatNumber === 1 ? "occupied" : "empty",
          locked: false,
          micEnabled: seatNumber === 1,
          ...(seatNumber === 1 ? { joinedAt: now } : {})
        });
      }
    });
  } catch (error) {
    const code = typeof error === "object" && error !== null && "code" in error
      ? (error as { code: unknown }).code
      : undefined;
    if (code === 6 || code === "already-exists") {
      const activeRooms = await activeRoomsQuery.get();
      throw new PartyRoomServiceError(
        "Kamu masih memiliki room aktif. Tutup room sebelumnya terlebih dahulu.",
        409,
        activeRooms.docs[0]?.id
      );
    }
    throw error;
  }

  return { roomId: reference.id };
}

export async function listRooms(input: {
  uid: string;
  limit?: number;
  cursor?: string;
  category?: (typeof categories)[number];
  excludeMine?: boolean;
}): Promise<{
  rooms: Array<Record<string, unknown>>;
  nextCursor: string | null;
}> {
  const limit = input.limit ?? 20;
  if (!Number.isInteger(limit) || limit < 1 || limit > 50) {
    throw new PartyRoomServiceError("Room list limit must be between 1 and 50.", 400);
  }
  let query: FirebaseFirestore.Query = db.collection("rooms")
    .where("isLive", "==", true)
    .orderBy("createdAt", "desc");
  if (input.category) query = query.where("category", "==", input.category);
  if (input.cursor) {
    const cursor = await roomRef(input.cursor).get();
    if (!cursor.exists) {
      throw new PartyRoomServiceError("Invalid room cursor.", 400);
    }
    query = query.startAfter(cursor);
  }
  const rooms: Array<Record<string, unknown>> = [];
  let pageQuery = query;
  let lastDocument: FirebaseFirestore.QueryDocumentSnapshot | undefined;
  let hasMore = false;
  while (rooms.length <= limit) {
    if (lastDocument) pageQuery = query.startAfter(lastDocument);
    const snapshot = await pageQuery.limit(100).get();
    if (snapshot.empty) break;
    for (const document of snapshot.docs) {
      lastDocument = document;
      const room = document.data();
      if (roomVisibility(room) !== "public") continue;
      if (input.excludeMine !== false && room.hostId === input.uid) continue;
      rooms.push(sanitizeRoom(document.id, room));
      if (rooms.length > limit) {
        hasMore = true;
        break;
      }
    }
    if (hasMore || snapshot.docs.length < 100) break;
  }
  const pageRooms = rooms.slice(0, limit);
  const roomsWithSpeakerCounts = await Promise.all(pageRooms.map(async (room) => {
    const seats = await roomRef(String(room.id)).collection("seats").where("status", "==", "occupied").get();
    return { ...room, speakerCount: seats.docs.length };
  }));
  return {
    rooms: roomsWithSpeakerCounts,
    nextCursor: hasMore ? String(pageRooms[pageRooms.length - 1].id) : null
  };
}

export async function getMyRoom(uid: string): Promise<{ room: Record<string, unknown> | null }> {
  const hostedRooms = await db.collection("rooms")
    .where("hostId", "==", uid)
    .where("isLive", "==", true)
    .limit(1)
    .get();
  const hostedRoom = hostedRooms.docs[0];
  if (hostedRoom) return { room: sanitizeRoom(hostedRoom.id, hostedRoom.data()) };

  const memberships = await db.collectionGroup("members").where("uid", "==", uid).get();
  for (const membership of memberships.docs) {
    const data = membership.data();
    if (data.role !== "moderator" && data.role !== "host") continue;
    const path = membership.ref.path.split("/");
    if (path.length !== 4 || path[0] !== "rooms" || path[2] !== "members") continue;
    const room = await roomRef(path[1]).get();
    if (room.exists && room.data()?.isLive === true) {
      return { room: sanitizeRoom(room.id, room.data()!) };
    }
  }
  return { room: null };
}

export async function findRandomRoom(input: {
  uid: string;
  category?: (typeof categories)[number];
  minAge?: number;
  maxAge?: number;
  minSpeakers?: number;
  maxSpeakers?: number;
}): Promise<{ roomId: string | null }> {
  const query = db.collection("rooms")
    .where("isLive", "==", true)
    .orderBy("createdAt", "desc");
  const candidateQuery = input.category
    ? query.where("category", "==", input.category)
    : query;
  const snapshot = await candidateQuery.limit(200).get();
  const candidates = snapshot.docs
    .filter((document) => {
      const room = document.data();
      return roomVisibility(room) === "public"
        && room.hostId !== input.uid;
    })
    .slice(0, 50);
  const currentYear = new Date().getFullYear();
  const eligible = await Promise.all(candidates.map(async (document) => {
    const room = document.data();
    if (input.minAge !== undefined || input.maxAge !== undefined) {
      const host = await db.collection("users").doc(String(room.hostId)).get();
      const birthYear = host.data()?.birthYear;
      if (typeof birthYear !== "number" || !Number.isInteger(birthYear) || birthYear < 1900 || birthYear > currentYear) {
        return null;
      }
      const age = currentYear - birthYear;
      if ((input.minAge !== undefined && age < input.minAge) || (input.maxAge !== undefined && age > input.maxAge)) {
        return null;
      }
    }
    if (input.minSpeakers !== undefined || input.maxSpeakers !== undefined) {
      const seats = await roomRef(document.id).collection("seats").where("status", "==", "occupied").get();
      const count = seats.docs.length;
      if ((input.minSpeakers !== undefined && count < input.minSpeakers)
        || (input.maxSpeakers !== undefined && count > input.maxSpeakers)) {
        return null;
      }
    }
    return document.id;
  }));
  const roomIds = eligible.filter((id): id is string => id !== null);
  if (roomIds.length === 0) return { roomId: null };
  return { roomId: roomIds[Math.floor(Math.random() * roomIds.length)] };
}

export async function getRoom(input: { roomId: string; uid: string }): Promise<{
  room: Record<string, unknown>;
  seats: Array<FirebaseFirestore.DocumentData>;
  members: Array<FirebaseFirestore.DocumentData>;
  availableSeats: number;
  inviteStatus?: "pending" | "accepted";
}> {
  const [roomSnapshot, memberSnapshot, inviteSnapshot] = await Promise.all([
    roomRef(input.roomId).get(),
    memberRef(input.roomId, input.uid).get(),
    inviteRef(input.roomId, input.uid).get()
  ]);
  if (!roomSnapshot.exists) throw new PartyRoomServiceError("Party room not found.", 404);
  const room = roomSnapshot.data() as FirebaseFirestore.DocumentData;
  const invite = inviteSnapshot.data();
  const inviteValid = inviteIsValid(invite);
  const canReadLockedRoom = memberSnapshot.exists || room.hostId === input.uid || inviteValid;
  if (roomVisibility(room) === "locked" && !canReadLockedRoom) {
    throw new PartyRoomServiceError(
      "Room ini terkunci dan hanya dapat dibuka oleh anggota atau pengguna yang diundang.",
      403,
      undefined,
      "ROOM_LOCKED_NO_INVITE"
    );
  }
  const [seatsSnapshot, membersSnapshot] = await Promise.all([
    roomRef(input.roomId).collection("seats").orderBy("seatNumber", "asc").get(),
    roomRef(input.roomId).collection("members").get()
  ]);
  const members = membersSnapshot.docs.map((document) => document.data());
  const currentMember = members.find((member) => member.uid === input.uid);
  const isOwner = room.hostId === input.uid;
  const canModerate = currentMember?.role === "host"
    || currentMember?.role === "moderator"
    || currentMember?.actingHost === true;
  const hasSeat = seatsSnapshot.docs.some((document) => {
    const seat = document.data();
    return seat.status === "occupied" && seat.userId === input.uid;
  });
  const seats: Array<FirebaseFirestore.DocumentData> = seatsSnapshot.docs.map((document) => {
    const seat = document.data();
    const locked = seatIsLocked(seat);
    const occupied = seat.status === "occupied";
    const targetUid = typeof seat.userId === "string" ? seat.userId : undefined;
    const targetMember = targetUid ? members.find((member) => member.uid === targetUid) : undefined;
    return {
      ...seat,
      locked,
      canTake: Boolean(currentMember)
        && !hasSeat
        && !occupied
        && ((seat.seatNumber !== 1 && seat.status === "empty" && !locked)
          || (seat.seatNumber === 1 && isOwner)
          || (isOwner && locked)),
      canLock: canModerate && seat.seatNumber !== 1,
      canMute: canModerate && occupied && targetMember?.role === "speaker" && targetUid !== input.uid
        && targetUid !== room.hostId,
      canKick: Boolean(canModerate && occupied && targetMember && targetMember.role !== "host"
        && targetUid !== input.uid && targetUid !== room.hostId)
    };
  });
  return {
    room: sanitizeRoom(roomSnapshot.id, room),
    seats,
    members,
    availableSeats: seats.filter((seat) =>
      seat.seatNumber !== 1 && seat.status === "empty" && !seat.locked
    ).length,
    ...(inviteValid && (invite?.status === "pending" || invite?.status === "accepted")
      ? { inviteStatus: invite.status }
      : {})
  };
}

export async function joinRoom(input: {
  roomId: string;
  uid: string;
  userName: string;
  password?: string;
  requestId?: string;
}): Promise<{ room: Record<string, unknown>; alreadyJoined: boolean }> {
  const name = z.string().trim().min(1).max(80).safeParse(input.userName);
  if (!name.success) throw new PartyRoomServiceError("Invalid user name.", 400);
  const reference = roomRef(input.roomId);
  const membership = memberRef(input.roomId, input.uid);
  const invite = inviteRef(input.roomId, input.uid);
  const actingHosts = reference.collection("members").where("actingHost", "==", true);
  const result = await db.runTransaction(async (transaction) => {
    const [roomSnapshot, memberSnapshot, inviteSnapshot, banSnapshot] = await Promise.all([
      transaction.get(reference),
      transaction.get(membership),
      transaction.get(invite),
      transaction.get(banRef(input.roomId, input.uid))
    ]);
    if (!roomSnapshot.exists) throw new PartyRoomServiceError("Party room not found.", 404);
    const room = roomSnapshot.data() as FirebaseFirestore.DocumentData;
    assertOpenRoom(room);
    if (banSnapshot.exists) throw new PartyRoomServiceError("You are banned from this room.", 403);
    const inviteValid = inviteIsValid(inviteSnapshot.data());
    if (roomVisibility(room) === "locked"
      && !memberSnapshot.exists
      && room.hostId !== input.uid
      && !inviteValid) {
      return { deniedLocked: true as const };
    }
    if (room.type === "password" && !memberSnapshot.exists && room.hostId !== input.uid
      && !(await passwordMatches(input.password ?? "", room.passwordHash))) {
      throw new PartyRoomServiceError("A valid room password is required.", 403, undefined, "ROOM_PASSWORD_REQUIRED");
    }
    const actingHostSnapshot = !memberSnapshot.exists && room.hostId === input.uid
      ? await transaction.get(actingHosts)
      : null;
    let listenerCount = typeof room.listenerCount === "number" ? room.listenerCount : 0;
    if (!memberSnapshot.exists) {
      const isReturningHost = room.hostId === input.uid;
      if (!isReturningHost) listenerCount += 1;
      transaction.set(membership, {
        uid: input.uid,
        userName: name.data,
        role: isReturningHost ? "host" : "listener",
        ...(isReturningHost ? { actingHost: false } : {}),
        micEnabled: false,
        joinedAt: FieldValue.serverTimestamp()
      });
      if (isReturningHost) {
        for (const actingHost of actingHostSnapshot?.docs ?? []) {
          transaction.update(actingHost.ref, { actingHost: false });
        }
        transaction.update(reference, {
          listenerCount,
          hostLeftAt: FieldValue.delete(),
          actingHostUid: FieldValue.delete(),
          updatedAt: FieldValue.serverTimestamp()
        });
      } else {
        transaction.update(reference, {
          listenerCount,
          updatedAt: FieldValue.serverTimestamp()
        });
      }
    }
    return {
      room: sanitizeRoom(reference.id, { ...room, listenerCount }),
      alreadyJoined: memberSnapshot.exists,
      deniedLocked: false as const
    };
  });
  if (result.deniedLocked) {
    if (input.requestId) {
      await writeAuditLog({
        actorUid: input.uid,
        action: "locked_join_denied",
        targetType: "party_room",
        targetId: input.roomId,
        metadata: { reason: "missing_invite" },
        requestId: input.requestId
      });
    }
    throw new PartyRoomServiceError(
      "Room ini terkunci dan membutuhkan undangan yang masih berlaku.",
      403,
      undefined,
      "ROOM_LOCKED_NO_INVITE"
    );
  }
  return { room: result.room, alreadyJoined: result.alreadyJoined };
}

export async function leaveRoom(input: { roomId: string; uid: string }): Promise<{ listenerCount: number }> {
  const reference = roomRef(input.roomId);
  const membership = memberRef(input.roomId, input.uid);
  const seats = seatRefs(input.roomId);
  const moderatorsQuery = reference.collection("members").where("role", "==", "moderator");
  return db.runTransaction(async (transaction) => {
    const [roomSnapshot, memberSnapshot, ...seatSnapshots] = await Promise.all([
      transaction.get(reference),
      transaction.get(membership),
      ...seats.map((seat) => transaction.get(seat))
    ]);
    if (!roomSnapshot.exists) throw new PartyRoomServiceError("Party room not found.", 404);
    const room = roomSnapshot.data() as FirebaseFirestore.DocumentData;
    let listenerCount = typeof room.listenerCount === "number" ? room.listenerCount : 0;
    if (memberSnapshot.exists) {
      const leavingMember = memberSnapshot.data() as FirebaseFirestore.DocumentData;
      const isRoomOwner = room.hostId === input.uid;
      const moderatorsSnapshot = isRoomOwner || leavingMember.actingHost === true
        ? await transaction.get(moderatorsQuery)
        : null;
      const moderatorDocs = moderatorsSnapshot?.docs ?? [];
      const moderators = moderatorDocs
        .filter((document) => document.id !== input.uid && document.data()?.role === "moderator")
        .sort((left, right) => {
          const leftData = left.data();
          const rightData = right.data();
          const leftTime = leftData.appointedAt?.toMillis?.() ?? leftData.joinedAt?.toMillis?.() ?? 0;
          const rightTime = rightData.appointedAt?.toMillis?.() ?? rightData.joinedAt?.toMillis?.() ?? 0;
          return leftTime - rightTime;
        });
      const nextActingHost = moderators.find((document) =>
        document.data()?.appointedBy === room.hostId
      ) ?? moderators[0];
      const wasInAudience = leavingMember.role !== "host"
        && !seatSnapshots.some((seat) => seat.exists && seat.data()?.userId === input.uid);
      if (wasInAudience) listenerCount = Math.max(0, listenerCount - 1);
      transaction.delete(membership);
      for (let index = 0; index < seatSnapshots.length; index += 1) {
        if (seatSnapshots[index].exists && seatSnapshots[index].data()?.userId === input.uid) {
          const locked = seatSnapshots[index].data()?.locked === true;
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
      transaction.update(reference, {
        listenerCount,
        ...(isRoomOwner ? { hostLeftAt: FieldValue.serverTimestamp() } : {}),
        ...(isRoomOwner || leavingMember.actingHost === true
          ? { actingHostUid: nextActingHost?.id ?? FieldValue.delete() }
          : {}),
        updatedAt: FieldValue.serverTimestamp()
      });
      if (isRoomOwner || leavingMember.actingHost === true) {
        for (const moderator of moderatorDocs) {
          if (moderator.data()?.actingHost === true) {
            transaction.update(moderator.ref, { actingHost: moderator.id === nextActingHost?.id });
          }
        }
        if (nextActingHost && !nextActingHost.data()?.actingHost) {
          transaction.update(nextActingHost.ref, { actingHost: true });
        }
      }
    }
    return { listenerCount };
  });
}

export async function closeRoom(input: { roomId: string; uid: string }): Promise<{ roomId: string; isLive: false }> {
  const reference = roomRef(input.roomId);
  const hostLock = hostRoomLockRef(input.uid);
  await db.runTransaction(async (transaction) => {
    const [roomSnapshot, hostLockSnapshot] = await Promise.all([
      transaction.get(reference),
      transaction.get(hostLock)
    ]);
    if (!roomSnapshot.exists) throw new PartyRoomServiceError("Party room not found.", 404);
    if (roomSnapshot.data()?.hostId !== input.uid) {
      throw new PartyRoomServiceError("Only the host can close this room.", 403);
    }
    transaction.update(reference, {
      isLive: false,
      closedAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp()
    });
    if (hostLockSnapshot.exists && hostLockSnapshot.data()?.roomId === input.roomId) {
      transaction.delete(hostLock);
    }
  });
  return { roomId: input.roomId, isLive: false };
}
