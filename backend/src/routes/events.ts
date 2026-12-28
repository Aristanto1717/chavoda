import { Router, type Response } from "express";
import { z } from "zod";
import { db, FieldValue } from "../lib/firebaseAdmin.js";
import { requireAdmin, requireAuth, type AuthedRequest } from "../middleware/auth.js";
import { writeAuditLog } from "../services/auditService.js";
import type { RequestContext } from "../middleware/requestContext.js";

const router = Router();

const eventSchema = z.object({
  title: z.string().trim().min(1).max(100),
  description: z.string().trim().min(1).max(500),
  startAt: z.union([z.string().datetime(), z.coerce.date()]),
  endAt: z.union([z.string().datetime(), z.coerce.date()]),
  bannerEmoji: z.string().trim().min(1).max(16),
  isActive: z.boolean().default(true),
  capacity: z.number().int().min(1).max(10000).nullable().optional()
});

function dateValue(value: unknown): Date {
  if (value instanceof Date) return value;
  if (typeof value === "object" && value !== null && "toDate" in value) {
    const converter = (value as { toDate?: () => Date }).toDate;
    if (typeof converter === "function") return converter.call(value);
  }
  if (typeof value === "string") return new Date(value);
  if (typeof value === "object" && value !== null && "_seconds" in value) {
    const seconds = (value as { _seconds?: unknown })._seconds;
    if (typeof seconds === "number") return new Date(seconds * 1000);
  }
  return new Date(NaN);
}

function serializeEvent(document: FirebaseFirestore.DocumentSnapshot): FirebaseFirestore.DocumentData {
  const data = document.data() as FirebaseFirestore.DocumentData;
  const startAt = dateValue(data.startAt);
  const endAt = dateValue(data.endAt);
  return {
    id: document.id,
    ...data,
    startAt: typeof data.startAt === "undefined" || Number.isNaN(startAt.getTime()) ? null : startAt.toISOString(),
    endAt: typeof data.endAt === "undefined" || Number.isNaN(endAt.getTime()) ? null : endAt.toISOString()
  };
}

router.get("/", requireAuth, async (_req, res: Response) => {
  try {
    const snapshot = await db.collection("events")
      .where("isActive", "==", true)
      .orderBy("startAt", "asc")
      .limit(20)
      .get();
    res.json(snapshot.docs.map(serializeEvent));
  } catch {
    res.status(500).json({ error: "Unable to retrieve events", code: "EVENTS_READ_FAILED" });
  }
});

router.get("/admin/list", requireAdmin, async (req, res: Response) => {
  try {
    const limit = typeof req.query.limit === "string" ? Number(req.query.limit) : 20;
    const safeLimit = Number.isInteger(limit) ? Math.min(Math.max(limit, 1), 100) : 20;
    const cursorId = typeof req.query.cursor === "string" ? req.query.cursor.trim() : "";
    let query = db.collection("events").orderBy("startAt", "desc");
    if (cursorId) {
      const cursor = await db.collection("events").doc(cursorId).get();
      if (!cursor.exists) return res.status(400).json({ error: "Invalid cursor", code: "INVALID_CURSOR" });
      query = query.startAfter(cursor);
    }
    const snapshot = await query.limit(safeLimit + 1).get();
    const hasMore = snapshot.docs.length > safeLimit;
    const pageDocs = hasMore ? snapshot.docs.slice(0, safeLimit) : snapshot.docs;
    res.json({
      items: pageDocs.map(serializeEvent),
      nextCursor: hasMore ? pageDocs[pageDocs.length - 1]?.id ?? null : null
    });
  } catch {
    res.status(500).json({ error: "Unable to retrieve admin events", code: "ADMIN_EVENTS_FAILED" });
  }
});

router.get("/:id", requireAuth, async (req, res: Response) => {
  const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const snapshot = await db.collection("events").doc(id).get();
  if (!snapshot.exists) {
    res.status(404).json({ error: "Event not found", code: "EVENT_NOT_FOUND" });
    return;
  }
  res.json(serializeEvent(snapshot));
});

router.post("/:id/join", requireAuth, async (req, res: Response) => {
  const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const authedReq = req as AuthedRequest;
  try {
    const eventRef = db.collection("events").doc(id);
    const participantRef = db.collection("event_participants").doc(id).collection("users").doc(authedReq.user.uid);
    await db.runTransaction(async (transaction) => {
      const [eventSnapshot, existing] = await Promise.all([
        transaction.get(eventRef),
        transaction.get(participantRef)
      ]);
      if (!eventSnapshot.exists) throw Object.assign(new Error("Event not found"), { status: 404 });
      if (eventSnapshot.data()?.isActive === false) throw Object.assign(new Error("Event is no longer active"), { status: 409 });
      if (existing.exists) return;
      const eventData = eventSnapshot.data() as FirebaseFirestore.DocumentData;
      if (typeof eventData.capacity === "number") {
        const participantCount = typeof eventData.participantCount === "number"
          ? eventData.participantCount
          : 0;
        if (participantCount >= eventData.capacity) {
          throw Object.assign(new Error("Event is full"), { status: 409 });
        }
      }
      transaction.set(participantRef, {
        uid: authedReq.user.uid,
        joinedAt: FieldValue.serverTimestamp()
      });
      const nextCount = typeof eventData.participantCount === "number"
        ? eventData.participantCount + 1
        : 1;
      transaction.update(eventRef, { participantCount: nextCount, updatedAt: FieldValue.serverTimestamp() });
    });
    res.json({ ok: true, joined: true, eventId: id, uid: authedReq.user.uid });
  } catch (error) {
    const status = typeof error === "object" && error !== null && "status" in error
      ? Number((error as { status?: number }).status)
      : 500;
    res.status(status >= 400 && status <= 599 ? status : 500).json({
      error: error instanceof Error ? error.message : "Unable to join event",
      code: status === 404 ? "EVENT_NOT_FOUND" : status === 409 ? "EVENT_INACTIVE" : "EVENT_JOIN_FAILED"
    });
  }
});

router.post("/:id/leave", requireAuth, async (req, res: Response) => {
  const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const authedReq = req as AuthedRequest;
  try {
    const eventRef = db.collection("events").doc(id);
    const participantRef = db.collection("event_participants").doc(id).collection("users").doc(authedReq.user.uid);
    await db.runTransaction(async (transaction) => {
      const [eventSnapshot, participantSnapshot] = await Promise.all([
        transaction.get(eventRef),
        transaction.get(participantRef)
      ]);
      if (!eventSnapshot.exists) throw Object.assign(new Error("Event not found"), { status: 404 });
      if (!participantSnapshot.exists) throw Object.assign(new Error("You are not participating in this event"), { status: 409 });
      transaction.delete(participantRef);
      const eventData = eventSnapshot.data() as FirebaseFirestore.DocumentData;
      const currentCount = typeof eventData.participantCount === "number" ? eventData.participantCount : 1;
      transaction.update(eventRef, {
        participantCount: Math.max(0, currentCount - 1),
        updatedAt: FieldValue.serverTimestamp()
      });
    });
    res.json({ ok: true, joined: false, eventId: id, uid: authedReq.user.uid });
  } catch (error) {
    const status = typeof error === "object" && error !== null && "status" in error
      ? Number((error as { status?: number }).status)
      : 500;
    res.status(status >= 400 && status <= 599 ? status : 500).json({
      error: error instanceof Error ? error.message : "Unable to leave event",
      code: status === 404 ? "EVENT_NOT_FOUND" : status === 409 ? "EVENT_NOT_JOINED" : "EVENT_LEAVE_FAILED"
    });
  }
});

router.get("/:id/participants", requireAuth, async (req, res: Response) => {
  const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  try {
    const users = db.collection("event_participants").doc(id).collection("users");
    const authedReq = req as AuthedRequest;
    const limit = typeof req.query.limit === "string" ? Number(req.query.limit) : 20;
    const safeLimit = Number.isInteger(limit) ? Math.min(Math.max(limit, 1), 100) : 20;
    const cursorId = typeof req.query.cursor === "string" ? req.query.cursor.trim() : "";
    let query = users.orderBy("joinedAt", "asc");
    if (cursorId) {
      const cursor = await users.doc(cursorId).get();
      if (!cursor.exists) return res.status(400).json({ error: "Invalid participant cursor", code: "INVALID_CURSOR" });
      query = query.startAfter(cursor);
    }
    const [snapshot, joinedSnapshot, countSnapshot] = await Promise.all([
      query.limit(safeLimit + 1).get(),
      users.doc(authedReq.user.uid).get(),
      users.count().get()
    ]);
    const hasMore = snapshot.docs.length > safeLimit;
    const pageDocs = hasMore ? snapshot.docs.slice(0, safeLimit) : snapshot.docs;
    const participants = await Promise.all(pageDocs.map(async (document) => {
      const profile = await db.collection("users").doc(document.id).get();
      const data = profile.exists ? profile.data() as FirebaseFirestore.DocumentData : {};
      const participantData = document.data();
      return {
        uid: document.id,
        displayName: typeof data.displayName === "string" && data.displayName.trim() ? data.displayName.trim() : "Chavoda User",
        photoURL: typeof data.photoURL === "string" ? data.photoURL : "",
        checkedIn: participantData.checkedIn === true
      };
    }));
    res.json({
      count: countSnapshot.data().count,
      joined: joinedSnapshot.exists,
      checkedIn: joinedSnapshot.exists && joinedSnapshot.data()?.checkedIn === true,
      participants,
      nextCursor: hasMore ? pageDocs[pageDocs.length - 1]?.id ?? null : null
    });
  } catch {
    res.status(500).json({ error: "Unable to retrieve event participants", code: "EVENT_PARTICIPANTS_FAILED" });
  }
});

router.post("/:id/check-in", requireAuth, async (req, res: Response) => {
  const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const authedReq = req as AuthedRequest;
  try {
    const eventRef = db.collection("events").doc(id);
    const participantRef = db.collection("event_participants").doc(id).collection("users").doc(authedReq.user.uid);
    const [eventSnapshot, participantSnapshot] = await Promise.all([
      eventRef.get(),
      participantRef.get()
    ]);
    if (!eventSnapshot.exists) throw Object.assign(new Error("Event not found"), { status: 404 });
    if (!participantSnapshot.exists) throw Object.assign(new Error("Join the event before check-in"), { status: 409 });
    const eventData = eventSnapshot.data() as FirebaseFirestore.DocumentData;
    if (eventData.isActive === false) throw Object.assign(new Error("Event is no longer active"), { status: 409 });

    const startAt = dateValue(eventData.startAt);
    const endAt = dateValue(eventData.endAt);
    const now = Date.now();
    if (
      !Number.isNaN(startAt.getTime())
      && !Number.isNaN(endAt.getTime())
      && (now < startAt.getTime() - 15 * 60_000 || now > endAt.getTime())
    ) {
      throw Object.assign(new Error("Check-in is only available during the event window"), { status: 409 });
    }

    const participantData = participantSnapshot.data() as FirebaseFirestore.DocumentData;
    await participantRef.set({
      ...participantData,
      checkedIn: true,
      checkedInAt: FieldValue.serverTimestamp()
    }, { merge: true });
    res.json({ ok: true, checkedIn: true, eventId: id });
  } catch (error) {
    const status = typeof error === "object" && error !== null && "status" in error
      ? Number((error as { status?: number }).status)
      : 500;
    res.status(status >= 400 && status <= 599 ? status : 500).json({
      error: error instanceof Error ? error.message : "Unable to check in",
      code: status === 404 ? "EVENT_NOT_FOUND" : status === 409 ? "EVENT_CHECK_IN_NOT_AVAILABLE" : "EVENT_CHECK_IN_FAILED"
    });
  }
});

router.post("/", requireAdmin, async (req, res: Response) => {
  const authedReq = req as AuthedRequest;
  const parsed = eventSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid event", code: "VALIDATION_ERROR", details: parsed.error.flatten() });
    return;
  }

  const startAt = parsed.data.startAt instanceof Date ? parsed.data.startAt : new Date(parsed.data.startAt);
  const endAt = parsed.data.endAt instanceof Date ? parsed.data.endAt : new Date(parsed.data.endAt);
  if (Number.isNaN(startAt.getTime()) || Number.isNaN(endAt.getTime()) || endAt.getTime() < startAt.getTime()) {
    res.status(400).json({ error: "Invalid event date range", code: "INVALID_EVENT_RANGE" });
    return;
  }

  try {
    const reference = db.collection("events").doc();
    const now = FieldValue.serverTimestamp();
    const event = {
      id: reference.id,
      title: parsed.data.title,
      description: parsed.data.description,
      startAt,
      endAt,
      bannerEmoji: parsed.data.bannerEmoji,
      isActive: parsed.data.isActive,
      capacity: parsed.data.capacity ?? null,
      createdAt: now
    };
    await reference.set(event);
    await writeAuditLog({
      actorUid: authedReq.user.uid,
      action: "event_create",
      targetType: "event",
      targetId: reference.id,
      metadata: { operation: "create", isActive: event.isActive },
      requestId: (req as RequestContext).requestId
    }).catch(() => undefined);
    res.status(200).json(event);
  } catch {
    res.status(500).json({ error: "Unable to create event", code: "EVENT_CREATE_FAILED" });
  }
});

router.patch("/:id", requireAdmin, async (req, res: Response) => {
  const authedReq = req as AuthedRequest;
  const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const schema = eventSchema.partial();
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid event update", code: "VALIDATION_ERROR", details: parsed.error.flatten() });
    return;
  }

  try {
    const reference = db.collection("events").doc(id);
    const snapshot = await reference.get();
    if (!snapshot.exists) {
      res.status(404).json({ error: "Event not found", code: "EVENT_NOT_FOUND" });
      return;
    }

    const updates: Record<string, unknown> = { ...parsed.data };
    if (parsed.data.startAt) updates.startAt = parsed.data.startAt instanceof Date ? parsed.data.startAt : new Date(parsed.data.startAt);
    if (parsed.data.endAt) updates.endAt = parsed.data.endAt instanceof Date ? parsed.data.endAt : new Date(parsed.data.endAt);

    const existing = snapshot.data() as FirebaseFirestore.DocumentData;
    const effectiveStart = updates.startAt instanceof Date
      ? updates.startAt
      : dateValue(existing.startAt);
    const effectiveEnd = updates.endAt instanceof Date
      ? updates.endAt
      : dateValue(existing.endAt);
    if (Number.isNaN(effectiveStart.getTime()) || Number.isNaN(effectiveEnd.getTime()) || effectiveEnd.getTime() < effectiveStart.getTime()) {
      res.status(400).json({ error: "Invalid event date range", code: "INVALID_EVENT_RANGE" });
      return;
    }
    await reference.update({ ...updates, updatedAt: FieldValue.serverTimestamp() });
    await writeAuditLog({
      actorUid: authedReq.user.uid,
      action: "event_update",
      targetType: "event",
      targetId: id,
      metadata: { operation: "update", fields: Object.keys(updates) },
      requestId: (req as RequestContext).requestId
    }).catch(() => undefined);
    res.json({ ok: true, id, ...updates });
  } catch {
    res.status(500).json({ error: "Unable to update event", code: "EVENT_UPDATE_FAILED" });
  }
});

router.delete("/:id", requireAdmin, async (req, res: Response) => {
  const authedReq = req as AuthedRequest;
  const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  try {
    const reference = db.collection("events").doc(id);
    const snapshot = await reference.get();
    if (!snapshot.exists) {
      res.status(404).json({ error: "Event not found", code: "EVENT_NOT_FOUND" });
      return;
    }
    await reference.delete();
    await writeAuditLog({
      actorUid: authedReq.user.uid,
      action: "event_delete",
      targetType: "event",
      targetId: id,
      metadata: { operation: "delete" },
      requestId: (req as RequestContext).requestId
    }).catch(() => undefined);
    res.json({ ok: true, id });
  } catch {
    res.status(500).json({ error: "Unable to delete event", code: "EVENT_DELETE_FAILED" });
  }
});

export default router;
