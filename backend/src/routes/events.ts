import { Router, type Response } from "express";
import { z } from "zod";
import { db, FieldValue } from "../lib/firebaseAdmin.js";
import { requireAdmin, requireAuth } from "../middleware/auth.js";

const router = Router();

const eventSchema = z.object({
  title: z.string().trim().min(1).max(100),
  description: z.string().trim().min(1).max(500),
  startAt: z.union([z.string().datetime(), z.coerce.date()]),
  endAt: z.union([z.string().datetime(), z.coerce.date()]),
  bannerEmoji: z.string().trim().min(1).max(16),
  isActive: z.boolean().default(true)
});

function validateRange(input: z.infer<typeof eventSchema>): Response | null {
  return null;
}

router.get("/", requireAuth, async (_req, res: Response) => {
  try {
    const snapshot = await db.collection("events")
      .where("isActive", "==", true)
      .orderBy("startAt", "asc")
      .limit(20)
      .get();
    res.json(snapshot.docs.map((document) => ({ id: document.id, ...document.data() })));
  } catch {
    res.status(500).json({ error: "Unable to retrieve events", code: "EVENTS_READ_FAILED" });
  }
});

router.get("/:id", requireAuth, async (req, res: Response) => {
  const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const snapshot = await db.collection("events").doc(id).get();
  if (!snapshot.exists) {
    res.status(404).json({ error: "Event not found", code: "EVENT_NOT_FOUND" });
    return;
  }
  res.json({ id: snapshot.id, ...snapshot.data() });
});

router.post("/", requireAdmin, async (req, res: Response) => {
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
      createdAt: now
    };
    await reference.set(event);
    res.status(200).json(event);
  } catch {
    res.status(500).json({ error: "Unable to create event", code: "EVENT_CREATE_FAILED" });
  }
});

router.patch("/:id", requireAdmin, async (req, res: Response) => {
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
    const effectiveStart = updates.startAt instanceof Date ? updates.startAt : existing.startAt instanceof Date ? existing.startAt : new Date(String(existing.startAt));
    const effectiveEnd = updates.endAt instanceof Date ? updates.endAt : existing.endAt instanceof Date ? existing.endAt : new Date(String(existing.endAt));
    if (Number.isNaN(effectiveStart.getTime()) || Number.isNaN(effectiveEnd.getTime()) || effectiveEnd.getTime() < effectiveStart.getTime()) {
      res.status(400).json({ error: "Invalid event date range", code: "INVALID_EVENT_RANGE" });
      return;
    }
    await reference.update({ ...updates, updatedAt: FieldValue.serverTimestamp() });
    res.json({ ok: true, id, ...updates });
  } catch {
    res.status(500).json({ error: "Unable to update event", code: "EVENT_UPDATE_FAILED" });
  }
});

export default router;
