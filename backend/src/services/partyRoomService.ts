import { randomBytes, scrypt as scryptCallback, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { z } from "zod";
import { db, FieldValue } from "../lib/firebaseAdmin.js";

const scrypt = promisify(scryptCallback);
const SEAT_COUNT = 10;
const categories = ["musik", "game", "ngobrol", "edukasi", "lainnya"] as const;
const roomTypes = ["public", "private", "password"] as const;

export class PartyRoomServiceError extends Error {
  constructor(message: string, readonly status: number, readonly roomId?: string) {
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
  return { id, ...room };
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

function hasAccess(roomType: unknown, memberExists: boolean, inviteExists: boolean): boolean {
  return roomType === "public" || memberExists || inviteExists;
}

export async function createRoom(input: CreateRoomInput): Promise<{ roomId: string }> {
  const parsed = createRoomSchema.safeParse(input);
  if (!parsed.success) {
    throw new PartyRoomServiceError("Invalid party room input.", 400);
  }
  const data = parsed.data;
  const reference = db.collection("rooms").doc();
  const now = FieldValue.serverTimestamp();
  const passwordHash = data.type === "password" ? await hashPassword(data.password ?? "") : undefined;
  const room = {
    id: reference.id,
    name: data.name,
    description: data.description,
    category: data.category,
    type: data.type,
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

export async function listRooms(input: { limit?: number; cursor?: string }): Promise<{
  rooms: Array<Record<string, unknown>>;
  nextCursor: string | null;
}> {
  const limit = input.limit ?? 20;
  if (!Number.isInteger(limit) || limit < 1 || limit > 50) {
    throw new PartyRoomServiceError("Room list limit must be between 1 and 50.", 400);
  }
  let query: FirebaseFirestore.Query = db.collection("rooms")
    .where("type", "==", "public")
    .orderBy("createdAt", "desc");
  if (input.cursor) {
    const cursor = await roomRef(input.cursor).get();
    if (!cursor.exists || cursor.data()?.type !== "public") {
      throw new PartyRoomServiceError("Invalid room cursor.", 400);
    }
    query = query.startAfter(cursor);
  }
  const snapshot = await query.limit(limit).get();
  const rooms = snapshot.docs
    .filter((document) => document.data().isLive === true)
    .map((document) => sanitizeRoom(document.id, document.data()));
  return {
    rooms,
    nextCursor: snapshot.docs.length === limit ? snapshot.docs[snapshot.docs.length - 1].id : null
  };
}

export async function getRoom(input: { roomId: string; uid: string }): Promise<{
  room: Record<string, unknown>;
  seats: Array<FirebaseFirestore.DocumentData>;
  members: Array<FirebaseFirestore.DocumentData>;
}> {
  const [roomSnapshot, memberSnapshot, inviteSnapshot] = await Promise.all([
    roomRef(input.roomId).get(),
    memberRef(input.roomId, input.uid).get(),
    inviteRef(input.roomId, input.uid).get()
  ]);
  if (!roomSnapshot.exists) throw new PartyRoomServiceError("Party room not found.", 404);
  const room = roomSnapshot.data() as FirebaseFirestore.DocumentData;
  if (!hasAccess(room.type, memberSnapshot.exists, inviteSnapshot.exists)) {
    throw new PartyRoomServiceError("Room membership or invite required.", 403);
  }
  const [seatsSnapshot, membersSnapshot] = await Promise.all([
    roomRef(input.roomId).collection("seats").orderBy("seatNumber", "asc").get(),
    roomRef(input.roomId).collection("members").get()
  ]);
  return {
    room: sanitizeRoom(roomSnapshot.id, room),
    seats: seatsSnapshot.docs.map((document) => document.data()),
    members: membersSnapshot.docs.map((document) => document.data())
  };
}

export async function joinRoom(input: {
  roomId: string;
  uid: string;
  userName: string;
  password?: string;
}): Promise<{ room: Record<string, unknown>; alreadyJoined: boolean }> {
  const name = z.string().trim().min(1).max(80).safeParse(input.userName);
  if (!name.success) throw new PartyRoomServiceError("Invalid user name.", 400);
  const reference = roomRef(input.roomId);
  const membership = memberRef(input.roomId, input.uid);
  const invite = inviteRef(input.roomId, input.uid);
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
    if (!memberSnapshot.exists && !hasAccess(room.type, false, inviteSnapshot.exists)) {
      if (room.type !== "password" || !(await passwordMatches(input.password ?? "", room.passwordHash))) {
        throw new PartyRoomServiceError("Room membership, invite, or valid password required.", 403);
      }
    }
    let listenerCount = typeof room.listenerCount === "number" ? room.listenerCount : 0;
    if (!memberSnapshot.exists) {
      listenerCount += 1;
      transaction.set(membership, {
        uid: input.uid,
        userName: name.data,
        role: "listener",
        micEnabled: false,
        joinedAt: FieldValue.serverTimestamp()
      });
      transaction.update(reference, {
        listenerCount,
        updatedAt: FieldValue.serverTimestamp()
      });
    }
    return {
      room: sanitizeRoom(reference.id, { ...room, listenerCount }),
      alreadyJoined: memberSnapshot.exists
    };
  });
  return result;
}

export async function leaveRoom(input: { roomId: string; uid: string }): Promise<{ listenerCount: number }> {
  const reference = roomRef(input.roomId);
  const membership = memberRef(input.roomId, input.uid);
  const seats = seatRefs(input.roomId);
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
      const wasInAudience = memberSnapshot.data()?.role !== "host"
        && !seatSnapshots.some((seat) => seat.exists && seat.data()?.userId === input.uid);
      if (wasInAudience) listenerCount = Math.max(0, listenerCount - 1);
      transaction.delete(membership);
      for (let index = 0; index < seatSnapshots.length; index += 1) {
        if (seatSnapshots[index].exists && seatSnapshots[index].data()?.userId === input.uid) {
          transaction.update(seats[index], {
            status: "empty",
            micEnabled: false,
            userId: FieldValue.delete(),
            userName: FieldValue.delete(),
            joinedAt: FieldValue.delete()
          });
        }
      }
      transaction.update(reference, {
        listenerCount,
        updatedAt: FieldValue.serverTimestamp()
      });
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
