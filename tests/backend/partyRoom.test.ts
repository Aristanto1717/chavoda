import express, { type NextFunction, type Request, type Response } from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { requestContext } from "../../backend/src/middleware/requestContext.js";

const state = vi.hoisted(() => ({
  documents: new Map<string, Record<string, unknown>>(),
  roomSequence: 0,
  transactionTail: Promise.resolve()
}));

vi.mock("../../backend/src/lib/firebaseAdmin.js", () => {
  const snapshot = (path: string) => {
    const data = state.documents.get(path);
    return {
      id: path.split("/").pop(),
      exists: Boolean(data),
      data: () => data ? { ...data } : undefined,
      ref: { path }
    };
  };
  const query = (
    collectionPath: string,
    filters: Array<[string, string, unknown]> = [],
    order?: [string, "asc" | "desc"],
    limit = Infinity,
    cursor?: string,
    collectionGroup = false
  ) => ({
    path: collectionPath,
    where: (field: string, operator: string, value: unknown) => query(collectionPath, [...filters, [field, operator, value]], order, limit, cursor, collectionGroup),
    orderBy: (field: string, direction: "asc" | "desc" = "asc") => query(collectionPath, filters, [field, direction], limit, cursor, collectionGroup),
    limit: (value: number) => query(collectionPath, filters, order, value, cursor, collectionGroup),
    startAfter: (document: { id?: string }) => query(collectionPath, filters, order, limit, document.id, collectionGroup),
    get: async () => {
      let entries = [...state.documents.entries()]
        .filter(([path]) => collectionGroup
          ? path.split("/").at(-2) === collectionPath
          : path.startsWith(`${collectionPath}/`) && !path.slice(collectionPath.length + 1).includes("/"))
        .filter(([, data]) => filters.every(([field, operator, value]) => {
          const current = data[field];
          const currentValue = current instanceof Date ? current.getTime() : current;
          const expectedValue = value instanceof Date ? value.getTime() : value;
          if (operator === "==") return currentValue === expectedValue;
          if (operator === ">") return typeof currentValue === "number" && typeof expectedValue === "number" && currentValue > expectedValue;
          if (operator === ">=") return typeof currentValue === "number" && typeof expectedValue === "number" && currentValue >= expectedValue;
          if (operator === "<") return typeof currentValue === "number" && typeof expectedValue === "number" && currentValue < expectedValue;
          if (operator === "<=") return typeof currentValue === "number" && typeof expectedValue === "number" && currentValue <= expectedValue;
          if (operator === "!=") return currentValue !== expectedValue;
          return true;
        }));
      if (order) {
        const [field, direction] = order;
        entries.sort((left, right) => {
          const leftValue = left[1][field];
          const rightValue = right[1][field];
          const comparison = typeof leftValue === "number" && typeof rightValue === "number"
            ? leftValue - rightValue
            : String(leftValue ?? "").localeCompare(String(rightValue ?? ""));
          return direction === "asc" ? comparison : -comparison;
        });
      }
      if (cursor) {
        const cursorIndex = entries.findIndex(([path]) => path.endsWith(`/${cursor}`));
        if (cursorIndex >= 0) entries = entries.slice(cursorIndex + 1);
      }
      return { docs: entries.slice(0, limit).map(([path]) => snapshot(path)), empty: entries.length === 0 };
    }
  });
  const reference = (path: string) => ({
    path,
    id: path.split("/").pop()!,
    collection: (name: string) => collection(`${path}/${name}`),
    get: async () => snapshot(path),
    set: async (data: Record<string, unknown>) => { state.documents.set(path, { ...data }); },
    update: async (data: Record<string, unknown>) => {
      const current = state.documents.get(path) ?? {};
      for (const [key, value] of Object.entries(data)) {
        if (typeof value === "object" && value !== null && "__deleteField" in value) delete current[key];
        else current[key] = value;
      }
      state.documents.set(path, current);
    },
    delete: async () => { state.documents.delete(path); }
  });
  const collection = (path: string) => ({
    doc: (id?: string) => {
      if (!id) state.roomSequence += 1;
      return reference(`${path}/${id ?? `room-${state.roomSequence}`}`);
    },
    ...query(path)
  });
  const db = {
    collection,
    collectionGroup: (name: string) => query(name, [], undefined, Infinity, undefined, true),
    runTransaction: async (callback: (transaction: {
      get: (ref: { path: string }) => Promise<ReturnType<typeof snapshot>>;
      set: (ref: { path: string }, data: Record<string, unknown>) => void;
      update: (ref: { path: string }, data: Record<string, unknown>) => void;
      delete: (ref: { path: string }) => void;
    }) => unknown) => {
      const previous = state.transactionTail;
      let release = () => {};
      state.transactionTail = new Promise<void>((resolve) => { release = resolve; });
      await previous;
      const writes: Array<{ operation: "create" | "set" | "update" | "delete"; path: string; data: Record<string, unknown> }> = [];
      const transaction = {
        get: async (ref: { path: string; get?: () => Promise<ReturnType<typeof snapshot>> }) =>
          ref.get ? ref.get() : snapshot(ref.path),
        create: (ref: { path: string }, data: Record<string, unknown>) => writes.push({ operation: "create", path: ref.path, data }),
        set: (ref: { path: string }, data: Record<string, unknown>) => writes.push({ operation: "set", path: ref.path, data }),
        update: (ref: { path: string }, data: Record<string, unknown>) => writes.push({ operation: "update", path: ref.path, data }),
        delete: (ref: { path: string }) => writes.push({ operation: "delete", path: ref.path, data: {} })
      };
      try {
        const result = await callback(transaction);
        for (const write of writes) {
          if (write.operation === "delete") state.documents.delete(write.path);
          else if (write.operation === "set" || write.operation === "create") state.documents.set(write.path, { ...write.data });
          else {
            const current = state.documents.get(write.path) ?? {};
            for (const [key, value] of Object.entries(write.data)) {
              if (typeof value === "object" && value !== null && "__deleteField" in value) delete current[key];
              else current[key] = value;
            }
            state.documents.set(write.path, current);
          }
        }
        return result;
      } finally {
        release();
      }
    }
  };
  return {
    db,
    FieldValue: {
      serverTimestamp: () => "SERVER_TIMESTAMP",
      delete: () => ({ __deleteField: true })
    }
  };
});

vi.mock("../../backend/src/middleware/auth.js", () => ({
  requireAuth: (req: Request & { user?: unknown }, res: Response, next: NextFunction) => {
    const token = (req.header("authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
    if (!token) {
      res.status(401).json({ error: "Missing bearer token" });
      return;
    }
    (req as unknown as { user: { uid: string } }).user = { uid: token };
    next();
  }
}));

import partyRoomRouter from "../../backend/src/routes/partyRoom.js";

const app = express();
app.use(requestContext);
app.use(express.json());
app.use("/api/party-rooms", partyRoomRouter);

function asUser(uid: string) {
  return { Authorization: `Bearer ${uid}` };
}

async function createRoom(host = "host", extra: Record<string, unknown> = {}) {
  return request(app)
    .post("/api/party-rooms")
    .set(asUser(host))
    .send({ name: "QA Party", category: "ngobrol", ...extra });
}

async function join(roomId: string, uid: string, body: Record<string, unknown> = {}) {
  return request(app).post(`/api/party-rooms/${roomId}/join`).set(asUser(uid)).send(body);
}

async function requestMic(roomId: string, uid: string) {
  return request(app).post(`/api/party-rooms/${roomId}/mic-request`).set(asUser(uid)).send();
}

async function takeSeat(roomId: string, uid: string, seatNumber = 2) {
  return request(app)
    .post(`/api/party-rooms/${roomId}/seats/${seatNumber}/take`)
    .set(asUser(uid))
    .send();
}

async function queueMic(roomId: string, uid: string, openSeat?: number) {
  await join(roomId, uid);
  const detail = await request(app).get(`/api/party-rooms/${roomId}`).set(asUser("host"));
  const emptySeats = detail.body.seats.filter((seat: { status: string }) => seat.status === "empty");
  for (const seat of emptySeats) {
    await request(app)
      .post(`/api/party-rooms/${roomId}/seats/${seat.seatNumber}/lock`)
      .set(asUser("host"))
      .send({ locked: true });
  }
  const queued = await requestMic(roomId, uid);
  if (openSeat !== undefined) {
    await request(app)
      .post(`/api/party-rooms/${roomId}/seats/${openSeat}/lock`)
      .set(asUser("host"))
      .send({ locked: false });
  }
  return queued;
}

async function approve(roomId: string, uid: string, actor = "host") {
  return request(app)
    .post(`/api/party-rooms/${roomId}/mic-requests/${uid}/approve`)
    .set(asUser(actor))
    .send();
}

beforeEach(() => {
  state.documents.clear();
  state.roomSequence = 0;
  state.transactionTail = Promise.resolve();
});

describe("party rooms", () => {
  it("creates a host seat and nine empty seats", async () => {
    const response = await createRoom();
    expect(response.status).toBe(201);
    expect(response.body.passwordHash).toBeUndefined();
    expect(state.documents.get(`rooms/${response.body.roomId}`)?.listenerCount).toBe(0);
    const detail = await request(app).get(`/api/party-rooms/${response.body.id}`).set(asUser("host"));
    expect(detail.status).toBe(200);
    expect(detail.body.seats).toHaveLength(10);
    expect(detail.body.seats[0]).toMatchObject({ seatNumber: 1, userId: "host", status: "occupied" });
    expect(detail.body.seats.slice(1).every((seat: { status: string }) => seat.status === "empty")).toBe(true);
    expect(detail.body.members).toHaveLength(1);
    expect(detail.body.members[0]).toMatchObject({ uid: "host", userName: "Chavoda User", role: "host" });
  });

  it("rejects a second live room for the same host and returns the active room ID", async () => {
    const first = await createRoom();
    const second = await createRoom();
    expect(first.status).toBe(201);
    expect(second.status).toBe(409);
    expect(second.body).toMatchObject({
      error: "Kamu masih memiliki room aktif. Tutup room sebelumnya terlebih dahulu.",
      roomId: first.body.roomId
    });
  });

  it("serializes concurrent room creation for one host", async () => {
    const [first, second] = await Promise.all([createRoom(), createRoom()]);
    expect([first.status, second.status].sort()).toEqual([201, 409]);
    expect([...state.documents.entries()].filter(([path, data]) =>
      /^rooms\/room-/.test(path) && data.isLive === true
    )).toHaveLength(1);
  });

  it("allows a host to create a new room after closing the previous room", async () => {
    const first = await createRoom();
    const closed = await request(app)
      .post(`/api/party-rooms/${first.body.roomId}/close`)
      .set(asUser("host"))
      .send();
    const second = await createRoom();
    expect(closed.status).toBe(200);
    expect(second.status).toBe(201);
    expect(second.body.roomId).not.toBe(first.body.roomId);
  });

  it("does not block another host from creating a room", async () => {
    expect((await createRoom("host-a")).status).toBe(201);
    expect((await createRoom("host-b")).status).toBe(201);
  });

  it("joins listeners idempotently and increments listener count once", async () => {
    const created = await createRoom();
    const first = await join(created.body.id, "listener");
    const replay = await join(created.body.id, "listener");
    expect(first.status).toBe(200);
    expect(replay.body.alreadyJoined).toBe(true);
    expect(replay.body.room.listenerCount).toBe(1);
  });

  it("lets a member take an open seat directly and reserves host seat 1", async () => {
    const created = await createRoom();
    await join(created.body.id, "listener");
    const beforeTake = await request(app).get(`/api/party-rooms/${created.body.id}`).set(asUser("listener"));
    expect(beforeTake.body.availableSeats).toBe(9);
    expect(beforeTake.body.seats[0].canTake).toBe(false);
    expect(beforeTake.body.seats[1].canTake).toBe(true);

    const hostSeatAttempt = await takeSeat(created.body.id, "listener", 1);
    expect(hostSeatAttempt.status).toBe(403);
    expect((await takeSeat(created.body.id, "listener", 2)).status).toBe(200);
    expect(state.documents.get(`rooms/${created.body.id}/members/listener`)).toMatchObject({
      role: "speaker",
      micEnabled: true
    });
    expect(state.documents.get(`rooms/${created.body.id}/seats/2`)).toMatchObject({
      userId: "listener",
      status: "occupied",
      locked: false
    });
    expect((await takeSeat(created.body.id, "listener", 2)).body.alreadyTaken).toBe(true);
    expect((await takeSeat(created.body.id, "listener", 3)).status).toBe(409);
  });

  it("blocks mic requests while an open seat can be taken", async () => {
    const created = await createRoom();
    await join(created.body.id, "listener");
    const blocked = await requestMic(created.body.id, "listener");
    expect(blocked.status).toBe(409);
    expect(blocked.body.code).toBe("SEAT_AVAILABLE");
    expect(state.documents.has(`rooms/${created.body.id}/micRequests/listener`)).toBe(false);
    expect([...state.documents.values()].some((document) =>
      document.action === "mic_request_blocked_seat_available"
    )).toBe(true);
  });

  it("allows room visibility changes only by the owner or acting host", async () => {
    const created = await createRoom();
    await join(created.body.id, "moderator");
    await request(app)
      .post(`/api/party-rooms/${created.body.id}/moderators`)
      .set(asUser("host"))
      .send({ uid: "moderator" });
    const regularModeratorLock = await request(app)
      .post(`/api/party-rooms/${created.body.id}/lock`)
      .set(asUser("moderator"))
      .send({ locked: true });
    expect(regularModeratorLock.status).toBe(403);

    expect((await request(app)
      .post(`/api/party-rooms/${created.body.id}/lock`)
      .set(asUser("host"))
      .send({ locked: true })).body.visibility).toBe("locked");
    expect((await request(app)
      .get(`/api/party-rooms/${created.body.id}`)
      .set(asUser("stranger"))).status).toBe(403);
    expect((await join(created.body.id, "stranger")).status).toBe(403);
    expect([...state.documents.values()].some((document) => document.action === "lock_room")).toBe(true);
  });

  it("does not allow a member to take a locked seat unless they own the room", async () => {
    const created = await createRoom();
    await join(created.body.id, "listener");
    await request(app)
      .post(`/api/party-rooms/${created.body.id}/seats/2/lock`)
      .set(asUser("host"))
      .send({ locked: true });
    expect((await takeSeat(created.body.id, "listener", 2)).status).toBe(403);
    await request(app).post(`/api/party-rooms/${created.body.id}/leave`).set(asUser("host")).send();
    await join(created.body.id, "host");
    expect((await takeSeat(created.body.id, "host", 2)).status).toBe(200);
  });

  it("leaves idempotently and does not decrement the count twice", async () => {
    const created = await createRoom();
    await join(created.body.id, "listener");
    const first = await request(app).post(`/api/party-rooms/${created.body.id}/leave`).set(asUser("listener")).send();
    const replay = await request(app).post(`/api/party-rooms/${created.body.id}/leave`).set(asUser("listener")).send();
    expect(first.status).toBe(200);
    expect(replay.body.listenerCount).toBe(0);
    const detail = await request(app).get(`/api/party-rooms/${created.body.id}`).set(asUser("host"));
    expect(detail.body.members.some((member: { uid: string }) => member.uid === "listener")).toBe(false);
  });

  it("keeps a room live when its host leaves and hands authority to the first moderator", async () => {
    const created = await createRoom();
    await join(created.body.id, "moderator");
    expect((await request(app)
      .post(`/api/party-rooms/${created.body.id}/moderators`)
      .set(asUser("host"))
      .send({ uid: "moderator" })).status).toBe(200);
    await join(created.body.id, "successor");
    expect((await request(app)
      .post(`/api/party-rooms/${created.body.id}/moderators`)
      .set(asUser("host"))
      .send({ uid: "successor" })).status).toBe(200);
    await join(created.body.id, "listener");

    const hostLeave = await request(app)
      .post(`/api/party-rooms/${created.body.id}/leave`)
      .set(asUser("host"))
      .send();
    expect(hostLeave.status).toBe(200);
    expect(state.documents.get(`rooms/${created.body.id}`)?.isLive).toBe(true);
    expect(state.documents.get(`rooms/${created.body.id}/seats/1`)).toMatchObject({
      status: "empty",
      micEnabled: false
    });
    expect(state.documents.has(`rooms/${created.body.id}/members/host`)).toBe(false);
    expect(state.documents.get(`rooms/${created.body.id}/members/moderator`)?.actingHost).toBe(true);
    expect((await request(app).get("/api/party-rooms/mine").set(asUser("host"))).body.room.id)
      .toBe(created.body.id);
    expect((await request(app).get("/api/party-rooms/mine").set(asUser("moderator"))).body.room.id)
      .toBe(created.body.id);
    expect((await request(app).get("/api/party-rooms").set(asUser("visitor"))).body.rooms)
      .toEqual(expect.arrayContaining([expect.objectContaining({ id: created.body.id })]));

    const actingHostLock = await request(app)
      .post(`/api/party-rooms/${created.body.id}/seats/2/lock`)
      .set(asUser("moderator"))
      .send({ locked: true });
    expect(actingHostLock.status).toBe(200);
    const actingHostRoomLock = await request(app)
      .post(`/api/party-rooms/${created.body.id}/lock`)
      .set(asUser("moderator"))
      .send({ locked: true });
    expect(actingHostRoomLock.status).toBe(200);
    await request(app)
      .post(`/api/party-rooms/${created.body.id}/leave`)
      .set(asUser("moderator"))
      .send();
    expect(state.documents.get(`rooms/${created.body.id}/members/successor`)?.actingHost).toBe(true);
    expect((await request(app).get("/api/party-rooms/mine").set(asUser("successor"))).body.room.id)
      .toBe(created.body.id);

    const hostReturn = await join(created.body.id, "host");
    expect(hostReturn.status).toBe(200);
    expect(state.documents.get(`rooms/${created.body.id}/members/host`)?.role).toBe("host");
    expect(state.documents.get(`rooms/${created.body.id}/members/successor`)?.actingHost).toBe(false);
    expect((await takeSeat(created.body.id, "host", 1)).status).toBe(200);
    expect((await request(app)
      .post(`/api/party-rooms/${created.body.id}/lock`)
      .set(asUser("host"))
      .send({ locked: false })).body.visibility).toBe("public");
  });

  it("hands acting-host authority to another moderator if the acting host is kicked", async () => {
    const created = await createRoom();
    for (const uid of ["acting-mod", "next-mod"]) {
      await join(created.body.id, uid);
      await request(app)
        .post(`/api/party-rooms/${created.body.id}/moderators`)
        .set(asUser("host"))
        .send({ uid });
    }
    await request(app).post(`/api/party-rooms/${created.body.id}/leave`).set(asUser("host")).send();
    expect(state.documents.get(`rooms/${created.body.id}/members/acting-mod`)?.actingHost).toBe(true);

    const kicked = await request(app)
      .post(`/api/party-rooms/${created.body.id}/members/acting-mod/kick`)
      .set(asUser("next-mod"))
      .send();
    expect(kicked.status).toBe(200);
    expect(state.documents.get(`rooms/${created.body.id}/members/next-mod`)?.actingHost).toBe(true);
    expect(state.documents.get(`rooms/${created.body.id}`)?.actingHostUid).toBe("next-mod");
  });

  it("clears a speaker's seat when they leave", async () => {
    const created = await createRoom();
    await join(created.body.roomId, "speaker");
    await takeSeat(created.body.roomId, "speaker");
    const leave = await request(app).post(`/api/party-rooms/${created.body.roomId}/leave`).set(asUser("speaker")).send();
    const detail = await request(app).get(`/api/party-rooms/${created.body.roomId}`).set(asUser("host"));
    expect(leave.status).toBe(200);
    expect(detail.body.seats[1]).toMatchObject({ status: "empty", micEnabled: false });
    expect(detail.body.members.some((member: { uid: string }) => member.uid === "speaker")).toBe(false);
  });

  it("allows only seated speakers, moderators, and hosts to toggle their own microphone", async () => {
    const created = await createRoom();
    const hostToggle = await request(app)
      .post(`/api/party-rooms/${created.body.id}/me/mic`)
      .set(asUser("host"))
      .send({ micEnabled: false });
    expect(hostToggle.status).toBe(200);
    expect(state.documents.get(`rooms/${created.body.id}/seats/1`)?.micEnabled).toBe(false);
    expect(state.documents.get(`rooms/${created.body.id}/members/host`)?.micEnabled).toBe(false);

    await join(created.body.id, "listener");
    const listenerToggle = await request(app)
      .post(`/api/party-rooms/${created.body.id}/me/mic`)
      .set(asUser("listener"))
      .send({ micEnabled: true });
    expect(listenerToggle.status).toBe(403);

    await join(created.body.id, "speaker");
    const speakerSeat = await takeSeat(created.body.id, "speaker");
    expect(speakerSeat.status).toBe(200);
    const speakerToggle = await request(app)
      .post(`/api/party-rooms/${created.body.id}/me/mic`)
      .set(asUser("speaker"))
      .send({ micEnabled: false });
    expect(speakerToggle.status).toBe(200);
    expect(state.documents.get(`rooms/${created.body.id}/seats/2`)?.micEnabled).toBe(false);
    expect(state.documents.get(`rooms/${created.body.id}/members/speaker`)?.micEnabled).toBe(false);
  });

  it("approves a microphone request into an open seat and assigns speaker role", async () => {
    const created = await createRoom();
    expect((await queueMic(created.body.id, "speaker", 2)).status).toBe(201);
    const approval = await approve(created.body.id, "speaker");
    expect(approval.status).toBe(200);
    expect(approval.body).toMatchObject({ seatNumber: 2, role: "speaker" });
    const detail = await request(app).get(`/api/party-rooms/${created.body.id}`).set(asUser("host"));
    expect(detail.body.seats[1]).toMatchObject({ userId: "speaker", status: "occupied" });
    expect(detail.body.members.find((member: { uid: string }) => member.uid === "speaker").role).toBe("speaker");
    expect(detail.body.room.listenerCount).toBe(0);
  });

  it("only exposes pending microphone requests to host and moderators", async () => {
    const created = await createRoom();
    await queueMic(created.body.id, "listener");
    const hostDetail = await request(app)
      .get(`/api/party-rooms/${created.body.id}`)
      .set(asUser("host"));
    const listenerDetail = await request(app)
      .get(`/api/party-rooms/${created.body.id}`)
      .set(asUser("listener"));
    expect(hostDetail.body.micRequests).toHaveLength(1);
    expect(listenerDetail.body.micRequests).toEqual([]);
  });

  it("counts listeners separately from speakers when members leave", async () => {
    const created = await createRoom();
    await join(created.body.id, "speaker");
    await join(created.body.id, "listener");
    await takeSeat(created.body.id, "speaker");

    const afterApproval = await request(app).get(`/api/party-rooms/${created.body.id}`).set(asUser("host"));
    expect(afterApproval.body.room.listenerCount).toBe(1);

    await request(app).post(`/api/party-rooms/${created.body.id}/leave`).set(asUser("speaker")).send();
    const afterSpeakerLeaves = await request(app).get(`/api/party-rooms/${created.body.id}`).set(asUser("host"));
    expect(afterSpeakerLeaves.body.room.listenerCount).toBe(1);

    await request(app).post(`/api/party-rooms/${created.body.id}/leave`).set(asUser("listener")).send();
    const afterListenerLeaves = await request(app).get(`/api/party-rooms/${created.body.id}`).set(asUser("host"));
    expect(afterListenerLeaves.body.room.listenerCount).toBe(0);
  });

  it("stores and returns room chat only for room members", async () => {
    const created = await createRoom();
    const nonMemberRead = await request(app)
      .get(`/api/party-rooms/${created.body.id}/messages`)
      .set(asUser("outsider"));
    expect(nonMemberRead.status).toBe(403);

    await join(created.body.id, "listener");
    const sent = await request(app)
      .post(`/api/party-rooms/${created.body.id}/messages`)
      .set(asUser("listener"))
      .send({ text: "Halo room" });
    expect(sent.status).toBe(200);
    expect(sent.body.message).toMatchObject({ senderId: "listener", text: "Halo room" });

    const history = await request(app)
      .get(`/api/party-rooms/${created.body.id}/messages`)
      .set(asUser("listener"));
    expect(history.status).toBe(200);
    expect(history.body.messages).toHaveLength(1);
    expect(history.body.messages[0]).toMatchObject({ senderId: "listener", text: "Halo room" });
    expect((await request(app)
      .post(`/api/party-rooms/${created.body.id}/messages`)
      .set(asUser("outsider"))
      .send({ text: "Tidak boleh" })).status).toBe(403);
  });

  it("supports older-message cursors and rejects invalid cursors", async () => {
    const created = await createRoom();
    for (let index = 0; index < 52; index += 1) {
      const id = `message-${String(index).padStart(2, "0")}`;
      state.documents.set(`rooms/${created.body.id}/messages/${id}`, {
        id,
        senderId: "host",
        senderName: "Host",
        text: `Pesan ${index}`,
        createdAt: `2026-01-01T00:00:${String(index).padStart(2, "0")}.000Z`
      });
    }
    const firstPage = await request(app)
      .get(`/api/party-rooms/${created.body.id}/messages`)
      .set(asUser("host"));
    expect(firstPage.status).toBe(200);
    expect(firstPage.body.messages).toHaveLength(50);
    expect(firstPage.body.nextCursor).toBe("message-02");
    const olderPage = await request(app)
      .get(`/api/party-rooms/${created.body.id}/messages?cursor=${firstPage.body.nextCursor}`)
      .set(asUser("host"));
    expect(olderPage.body.messages).toHaveLength(2);
    expect(olderPage.body.nextCursor).toBeNull();
    const invalidCursor = await request(app)
      .get(`/api/party-rooms/${created.body.id}/messages?cursor=missing`)
      .set(asUser("host"));
    expect(invalidCursor.status).toBe(400);
  });

  it("queues mic requests when all ten speaker seats are occupied and refuses approval", async () => {
    const created = await createRoom();
    for (let index = 1; index <= 9; index += 1) {
      const uid = `user-${index}`;
      await join(created.body.id, uid);
      expect((await takeSeat(created.body.id, uid, index + 1)).status).toBe(200);
    }
    await join(created.body.id, "user-10");
    const queued = await request(app).post(`/api/party-rooms/${created.body.id}/mic-request`).set(asUser("user-10")).send();
    expect(queued.status).toBe(201);
    expect(queued.body.queued).toBe(true);
    expect((await approve(created.body.id, "user-10")).status).toBe(409);
  });

  it("kicks a speaker, clears their seat, and bans them from rejoining", async () => {
    const created = await createRoom();
    await join(created.body.id, "speaker");
    await takeSeat(created.body.id, "speaker");
    const kicked = await request(app)
      .post(`/api/party-rooms/${created.body.id}/members/speaker/kick`)
      .set(asUser("host"))
      .send();
    expect(kicked.status).toBe(200);
    expect(kicked.body.banned).toBe(true);
    const detail = await request(app).get(`/api/party-rooms/${created.body.id}`).set(asUser("host"));
    expect(detail.body.seats[1]).toMatchObject({ status: "empty", micEnabled: false });
    expect((await join(created.body.id, "speaker")).status).toBe(403);
  });

  it("rejects self-kick with 400 and prevents kicking the host", async () => {
    const created = await createRoom();
    const selfKick = await request(app)
      .post(`/api/party-rooms/${created.body.id}/members/host/kick`)
      .set(asUser("host"))
      .send();
    expect(selfKick.status).toBe(400);

    await join(created.body.id, "speaker");
    await takeSeat(created.body.id, "speaker");
    const hostKick = await request(app)
      .post(`/api/party-rooms/${created.body.id}/members/host/kick`)
      .set(asUser("speaker"))
      .send();
    expect(hostKick.status).toBe(403);
  });

  it("allows host mute of speakers but denies speakers and moderators muting the host", async () => {
    const created = await createRoom();
    for (const [index, uid] of ["speaker-a", "speaker-b"].entries()) {
      await join(created.body.id, uid);
      expect((await takeSeat(created.body.id, uid, index + 2)).status).toBe(200);
    }

    const hostMute = await request(app)
      .post(`/api/party-rooms/${created.body.id}/seats/2/mute`)
      .set(asUser("host"))
      .send({ muted: true });
    expect(hostMute.status).toBe(200);
    expect(state.documents.get(`rooms/${created.body.id}/seats/2`)?.micEnabled).toBe(false);
    const hostUnmute = await request(app)
      .post(`/api/party-rooms/${created.body.id}/seats/2/mute`)
      .set(asUser("host"))
      .send({ muted: false });
    expect(hostUnmute.status).toBe(200);
    expect(state.documents.get(`rooms/${created.body.id}/seats/2`)?.micEnabled).toBe(true);

    const speakerMute = await request(app)
      .post(`/api/party-rooms/${created.body.id}/seats/3/mute`)
      .set(asUser("speaker-a"))
      .send({ muted: true });
    expect(speakerMute.status).toBe(403);
    const speakerMuteHost = await request(app)
      .post(`/api/party-rooms/${created.body.id}/seats/1/mute`)
      .set(asUser("speaker-a"))
      .send({ muted: true });
    expect(speakerMuteHost.status).toBe(403);

    await request(app)
      .post(`/api/party-rooms/${created.body.id}/moderators`)
      .set(asUser("host"))
      .send({ uid: "speaker-b" });
    const hostMuteModerator = await request(app)
      .post(`/api/party-rooms/${created.body.id}/seats/3/mute`)
      .set(asUser("host"))
      .send({ muted: true });
    expect(hostMuteModerator.status).toBe(400);
    const moderatorMuteSpeaker = await request(app)
      .post(`/api/party-rooms/${created.body.id}/seats/2/mute`)
      .set(asUser("speaker-b"))
      .send({ muted: true });
    expect(moderatorMuteSpeaker.status).toBe(200);
    const moderatorMuteHost = await request(app)
      .post(`/api/party-rooms/${created.body.id}/seats/1/mute`)
      .set(asUser("speaker-b"))
      .send({ muted: true });
    expect(moderatorMuteHost.status).toBe(403);
    const moderatorKickHost = await request(app)
      .post(`/api/party-rooms/${created.body.id}/members/host/kick`)
      .set(asUser("speaker-b"))
      .send();
    expect(moderatorKickHost.status).toBe(403);
    const hostMuteSelfThroughOtherEndpoint = await request(app)
      .post(`/api/party-rooms/${created.body.id}/seats/1/mute`)
      .set(asUser("host"))
      .send({ muted: true });
    expect(hostMuteSelfThroughOtherEndpoint.status).toBe(403);
  });

  it("mutes all speakers and reports the count, while denying non-host/non-moderator mute-all", async () => {
    const created = await createRoom();
    for (const uid of ["speaker-a", "speaker-b", "moderator", "listener"]) await join(created.body.id, uid);
    await takeSeat(created.body.id, "speaker-a", 2);
    await takeSeat(created.body.id, "speaker-b", 3);
    await request(app).post(`/api/party-rooms/${created.body.id}/moderators`).set(asUser("host")).send({ uid: "moderator" });
    const denied = await request(app)
      .post(`/api/party-rooms/${created.body.id}/seats/mute-all`)
      .set(asUser("listener"))
      .send();
    expect(denied.status).toBe(403);
    const muted = await request(app)
      .post(`/api/party-rooms/${created.body.id}/seats/mute-all`)
      .set(asUser("host"))
      .send();
    expect(muted.status).toBe(200);
    expect(muted.body.mutedCount).toBe(2);
    expect(state.documents.get(`rooms/${created.body.id}/seats/2`)?.micEnabled).toBe(false);
    expect(state.documents.get(`rooms/${created.body.id}/seats/3`)?.micEnabled).toBe(false);
  });

  it("denies non-moderators lock, approve, reject, and appoint actions", async () => {
    const created = await createRoom();
    await join(created.body.id, "listener");
    await requestMic(created.body.id, "listener");
    await join(created.body.id, "other-listener");
    const lock = await request(app)
      .post(`/api/party-rooms/${created.body.id}/seats/3/lock`)
      .set(asUser("other-listener"))
      .send({ locked: true });
    const approveResult = await request(app)
      .post(`/api/party-rooms/${created.body.id}/mic-requests/listener/approve`)
      .set(asUser("other-listener"))
      .send();
    const rejectResult = await request(app)
      .post(`/api/party-rooms/${created.body.id}/mic-requests/listener/reject`)
      .set(asUser("other-listener"))
      .send();
    const appoint = await request(app)
      .post(`/api/party-rooms/${created.body.id}/moderators`)
      .set(asUser("other-listener"))
      .send({ uid: "listener" });
    const invite = await request(app)
      .post(`/api/party-rooms/${created.body.id}/invites`)
      .set(asUser("other-listener"))
      .send({ uid: "invite-target" });
    expect([lock.status, approveResult.status, rejectResult.status, appoint.status, invite.status])
      .toEqual([403, 403, 403, 403, 403]);
  });

  it("allows only the host to remove a moderator and preserves the member's speaker state", async () => {
    const created = await createRoom();
    await join(created.body.id, "moderator");
    await takeSeat(created.body.id, "moderator", 2);
    await request(app)
      .post(`/api/party-rooms/${created.body.id}/moderators`)
      .set(asUser("host"))
      .send({ uid: "moderator" });

    const denied = await request(app)
      .delete(`/api/party-rooms/${created.body.id}/moderators/moderator`)
      .set(asUser("moderator"));
    expect(denied.status).toBe(403);

    const removed = await request(app)
      .delete(`/api/party-rooms/${created.body.id}/moderators/moderator`)
      .set(asUser("host"));
    expect(removed.status).toBe(200);
    expect(removed.body.role).toBe("speaker");
    expect(state.documents.get(`rooms/${created.body.id}/members/moderator`)?.role).toBe("speaker");
  });

  it("writes audit entries for approve, reject, mute, lock, kick, and moderator appointment", async () => {
    const created = await createRoom();
    expect((await queueMic(created.body.id, "speaker", 2)).status).toBe(201);
    expect((await approve(created.body.id, "speaker")).status).toBe(200);
    await request(app)
      .post(`/api/party-rooms/${created.body.id}/seats/2/mute`)
      .set(asUser("host"))
      .send({ muted: true });
    await request(app)
      .post(`/api/party-rooms/${created.body.id}/seats/3/lock`)
      .set(asUser("host"))
      .send({ locked: true });
    await request(app)
      .post(`/api/party-rooms/${created.body.id}/moderators`)
      .set(asUser("host"))
      .send({ uid: "speaker" });
    await request(app)
      .delete(`/api/party-rooms/${created.body.id}/moderators/speaker`)
      .set(asUser("host"));
    await request(app)
      .post(`/api/party-rooms/${created.body.id}/members/speaker/kick`)
      .set(asUser("host"))
      .send();

    await queueMic(created.body.id, "listener");
    await request(app)
      .post(`/api/party-rooms/${created.body.id}/mic-requests/listener/reject`)
      .set(asUser("host"))
      .send();

    const actions = [...state.documents.entries()]
      .filter(([path]) => path.startsWith("audit_logs/"))
      .map(([, data]) => data.action);
    expect(actions).toEqual(expect.arrayContaining([
      "approve",
      "reject",
      "mute_other",
      "lock",
      "kick",
      "appoint_moderator",
      "remove_moderator"
    ]));
  });

  it("does not allocate a locked seat", async () => {
    const created = await createRoom();
    const locked = await request(app)
      .post(`/api/party-rooms/${created.body.id}/seats/2/lock`)
      .set(asUser("host"))
      .send({ locked: true });
    expect(locked.status).toBe(200);
    expect((await queueMic(created.body.id, "speaker", 3)).status).toBe(201);
    expect((await approve(created.body.id, "speaker")).body.seatNumber).toBe(3);
    const detail = await request(app).get(`/api/party-rooms/${created.body.id}`).set(asUser("host"));
    expect(detail.body.seats[1].status).toBe("locked");
  });

  it("locks an occupied seat for future use and preserves the lock after its speaker leaves", async () => {
    const created = await createRoom();
    await join(created.body.id, "speaker");
    expect((await takeSeat(created.body.id, "speaker", 2)).status).toBe(200);
    await join(created.body.id, "listener");

    const locked = await request(app)
      .post(`/api/party-rooms/${created.body.id}/seats/2/lock`)
      .set(asUser("host"))
      .send({ locked: true });
    expect(locked.status).toBe(200);
    expect(locked.body.status).toBe("occupied");
    expect((await request(app).get(`/api/party-rooms/${created.body.id}`).set(asUser("host"))).body.seats[1])
      .toMatchObject({ status: "occupied", locked: true, userId: "speaker" });

    await request(app).post(`/api/party-rooms/${created.body.id}/leave`).set(asUser("speaker")).send();
    const detailAfterLeave = await request(app).get(`/api/party-rooms/${created.body.id}`).set(asUser("host"));
    expect(detailAfterLeave.body.seats[1]).toMatchObject({ status: "locked", locked: true });
    expect((await takeSeat(created.body.id, "listener", 2)).status).toBe(403);

    const unlocked = await request(app)
      .post(`/api/party-rooms/${created.body.id}/seats/2/lock`)
      .set(asUser("host"))
      .send({ locked: false });
    expect(unlocked.status).toBe(200);
    expect(unlocked.body.status).toBe("empty");
  });

  it("requires and verifies password-room passwords without exposing the hash", async () => {
    const created = await createRoom("host", { type: "password", password: "safe-room-pass" });
    expect(created.body.passwordHash).toBeUndefined();
    const persistedRoom = state.documents.get(`rooms/${created.body.roomId}`);
    expect(persistedRoom?.passwordHash).toEqual(expect.any(String));
    expect(JSON.stringify(persistedRoom)).not.toContain("safe-room-pass");
    const publicDetail = await request(app).get(`/api/party-rooms/${created.body.roomId}`).set(asUser("stranger"));
    expect(publicDetail.status).toBe(200);
    expect(publicDetail.body.room.passwordHash).toBeUndefined();
    expect((await join(created.body.roomId, "listener")).status).toBe(403);
    expect((await join(created.body.roomId, "listener", { password: "wrong-password" })).status).toBe(403);
    expect((await join(created.body.roomId, "listener", { password: "safe-room-pass" })).status).toBe(200);
  });

  it("lists only live public rooms", async () => {
    const publicRoom = await createRoom("owner-public");
    await createRoom("owner-locked", { type: "private" });
    const response = await request(app).get("/api/party-rooms").set(asUser("visitor"));
    expect(response.status).toBe(200);
    expect(response.body.rooms.map((room: { id: string }) => room.id)).toEqual([publicRoom.body.roomId]);
    expect(response.body.rooms[0].speakerCount).toBe(1);
  });

  it("defaults rooms without visibility to public, excludes the caller's room, and exposes Room Saya", async () => {
    const ownRoom = await createRoom("host");
    state.documents.set("rooms/legacy-public", {
      id: "legacy-public",
      name: "Legacy room",
      type: "public",
      hostId: "legacy-host",
      isLive: true,
      createdAt: "2025-01-01"
    });
    state.documents.set("rooms/legacy-private", {
      id: "legacy-private",
      name: "Legacy private",
      type: "private",
      hostId: "legacy-host-2",
      isLive: true,
      createdAt: "2025-01-02"
    });
    const mine = await request(app).get("/api/party-rooms/mine").set(asUser("host"));
    expect(mine.status).toBe(200);
    expect(mine.body.room.id).toBe(ownRoom.body.roomId);
    const ownListing = await request(app).get("/api/party-rooms").set(asUser("host"));
    expect(ownListing.body.rooms.map((room: { id: string }) => room.id)).toEqual(["legacy-public"]);
    const legacyDetail = await request(app).get("/api/party-rooms/legacy-public").set(asUser("visitor"));
    expect(legacyDetail.status).toBe(200);
    expect(legacyDetail.body.room.visibility).toBe("public");
  });

  it("rejects private joins without an invitation", async () => {
    const created = await createRoom("host", { type: "private" });
    expect((await join(created.body.roomId, "listener")).status).toBe(403);
    const detail = await request(app).get(`/api/party-rooms/${created.body.roomId}`).set(asUser("listener"));
    expect(detail.status).toBe(403);
    expect(detail.body.code).toBe("ROOM_LOCKED_NO_INVITE");
    expect([...state.documents.values()].some((document) => document.action === "locked_join_denied")).toBe(true);
  });

  it("resolves and expires invites, notifies invitees, and supports accept/join and revoke", async () => {
    const created = await createRoom("host", { visibility: "locked" });
    state.documents.set("users/guest", { username: "guest-name", displayName: "Guest" });
    state.documents.set("users/second-guest", { username: "second_guest" });
    const invited = await request(app)
      .post(`/api/party-rooms/${created.body.roomId}/invites`)
      .set(asUser("host"))
      .send({ targetUsername: "guest-name" });
    expect(invited.status).toBe(201);
    expect(invited.body.status).toBe("pending");
    expect(state.documents.get(`rooms/${created.body.roomId}/invites/guest`)?.expiresAt).toBeInstanceOf(Date);
    const notification = [...state.documents.entries()].find(([path]) => path.startsWith("notifications/guest/items/"))?.[1];
    expect(notification?.type).toBe("room_invite");
    expect(notification?.data).toMatchObject({ roomId: created.body.roomId, roomName: "QA Party" });

    const inviteList = await request(app).get("/api/party-rooms/invites/me").set(asUser("guest"));
    expect(inviteList.status).toBe(200);
    expect(inviteList.body.invites).toHaveLength(1);
    const invitedDetail = await request(app).get(`/api/party-rooms/${created.body.roomId}`).set(asUser("guest"));
    expect(invitedDetail.status).toBe(200);
    expect(invitedDetail.body.inviteStatus).toBe("pending");

    const accepted = await request(app)
      .post(`/api/party-rooms/${created.body.roomId}/invites/accept`)
      .set(asUser("guest"))
      .send();
    expect(accepted.status).toBe(200);
    expect((await join(created.body.roomId, "guest")).status).toBe(200);

    await request(app)
      .post(`/api/party-rooms/${created.body.roomId}/invites`)
      .set(asUser("host"))
      .send({ targetChavodaId: "second_guest" });
    const revoked = await request(app)
      .post(`/api/party-rooms/${created.body.roomId}/invites/second-guest/revoke`)
      .set(asUser("host"))
      .send();
    expect(revoked.status).toBe(200);
    expect(state.documents.get(`rooms/${created.body.roomId}/invites/second-guest`)?.status).toBe("revoked");
    expect([...state.documents.values()].some((document) => document.type === "room_invite_revoked")).toBe(true);

    const expiredInvite = state.documents.get(`rooms/${created.body.roomId}/invites/second-guest`);
    expect(expiredInvite?.status).toBe("revoked");
    const auditActions = [...state.documents.values()].map((document) => document.action);
    expect(auditActions).toEqual(expect.arrayContaining(["invite_create", "accept_invite", "revoke_invite"]));
  });

  it("returns no locked-room access when an invitation has expired", async () => {
    const created = await createRoom("host", { visibility: "locked" });
    state.documents.set("users/guest", { username: "guest-name" });
    state.documents.set(`rooms/${created.body.roomId}/invites/guest`, {
      uid: "guest",
      invitedBy: "host",
      status: "pending",
      expiresAt: new Date(Date.now() - 1000)
    });
    expect((await request(app).get(`/api/party-rooms/${created.body.roomId}`).set(asUser("guest"))).status).toBe(403);
    const accept = await request(app)
      .post(`/api/party-rooms/${created.body.roomId}/invites/accept`)
      .set(asUser("guest"))
      .send();
    expect(accept.status).toBe(410);
    expect(state.documents.get(`rooms/${created.body.roomId}/invites/guest`)?.status).toBe("expired");
  });

  it("selects random public rooms using category, host age, and occupied-seat filters", async () => {
    const currentYear = new Date().getFullYear();
    state.documents.set("users/room-host", { birthYear: currentYear - 30 });
    state.documents.set("users/self", { birthYear: currentYear - 28 });
    const eligibleRoom = await createRoom("room-host", { category: "game" });
    await join(eligibleRoom.body.roomId, "speaker");
    expect((await takeSeat(eligibleRoom.body.roomId, "speaker")).status).toBe(200);
    await createRoom("locked-host", { type: "private", category: "game" });
    await createRoom("other-category", { category: "musik" });
    await createRoom("self", { category: "game" });

    const result = await request(app)
      .post("/api/party-rooms/random")
      .set(asUser("self"))
      .send({ category: "game", minAge: 29, maxAge: 31, minSpeakers: 2, maxSpeakers: 2 });
    expect(result.status).toBe(200);
    expect(result.body.roomId).toBe(eligibleRoom.body.roomId);
    const noMatches = await request(app)
      .get("/api/party-rooms/random?minAge=99")
      .set(asUser("self"));
    expect(noMatches.body.roomId).toBeNull();
  });

  it("serializes concurrent approvals so users cannot occupy the same seat", async () => {
    const created = await createRoom();
    for (let index = 1; index <= 8; index += 1) {
      const uid = `speaker-${index}`;
      await join(created.body.id, uid);
      expect((await takeSeat(created.body.id, uid, index + 1)).status).toBe(200);
    }
    await request(app)
      .post(`/api/party-rooms/${created.body.id}/seats/10/lock`)
      .set(asUser("host"))
      .send({ locked: true });
    for (const uid of ["last-a", "last-b"]) {
      await join(created.body.id, uid);
      expect((await requestMic(created.body.id, uid)).status).toBe(201);
    }
    await request(app)
      .post(`/api/party-rooms/${created.body.id}/seats/10/lock`)
      .set(asUser("host"))
      .send({ locked: false });
    const approvals = await Promise.all([
      approve(created.body.id, "last-a"),
      approve(created.body.id, "last-b")
    ]);
    expect(approvals.map((response) => response.status).sort()).toEqual([200, 409]);
    const detail = await request(app).get(`/api/party-rooms/${created.body.id}`).set(asUser("host"));
    const occupiedSeats = detail.body.seats.filter((seat: { status: string }) => seat.status === "occupied");
    expect(occupiedSeats).toHaveLength(10);
    expect(new Set(occupiedSeats.map((seat: { userId: string }) => seat.userId)).size).toBe(10);
  });
});
