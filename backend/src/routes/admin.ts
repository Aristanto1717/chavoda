import { Router, type Response } from "express";
import { z } from "zod";
import { db } from "../lib/firebaseAdmin.js";
import { requireAdmin, type AuthedRequest } from "../middleware/auth.js";
import { getMetricsSummary } from "../services/metricsService.js";
import { writeAuditLog } from "../services/auditService.js";
import type { RequestContext } from "../middleware/requestContext.js";

const router = Router();

router.get("/users", requireAdmin, async (req, res: Response) => {
  try {
    const limit = typeof req.query.limit === "string" ? Number(req.query.limit) : 20;
    const safeLimit = Number.isInteger(limit) ? Math.min(Math.max(limit, 1), 100) : 20;
    const role = typeof req.query.role === "string" && ["admin", "user"].includes(req.query.role) ? req.query.role : undefined;
    const cursorId = typeof req.query.cursor === "string" ? req.query.cursor.trim() : "";
    let query = db.collection("users").orderBy("createdAt", "desc");
    if (role) query = db.collection("users").where("role", "==", role).orderBy("createdAt", "desc");
    if (cursorId) {
      const cursor = await db.collection("users").doc(cursorId).get();
      if (!cursor.exists) return res.status(400).json({ error: "Invalid cursor", code: "INVALID_CURSOR" });
      query = query.startAfter(cursor);
    }
    const snapshot = await query.limit(safeLimit + 1).get();
    const hasMore = snapshot.docs.length > safeLimit;
    const pageDocs = hasMore ? snapshot.docs.slice(0, safeLimit) : snapshot.docs;
    const users = pageDocs.map((document) => {
      const data = document.data();
      return {
        uid: document.id,
        displayName: typeof data.displayName === "string" ? data.displayName : "Chavoda User",
        username: typeof data.username === "string" ? data.username : "",
        role: data.role === "admin" ? "admin" : "user",
        accountStatus: typeof data.accountStatus === "string" ? data.accountStatus : "active",
        createdAt: data.createdAt ?? null
      };
    });
    res.json({ items: users, nextCursor: hasMore ? pageDocs[pageDocs.length - 1]?.id ?? null : null });
  } catch {
    res.status(500).json({ error: "Unable to retrieve users", code: "ADMIN_USERS_FAILED" });
  }
});

router.patch("/users/:uid/role", requireAdmin, async (req, res: Response) => {
  const authedReq = req as AuthedRequest;
  const uid = Array.isArray(req.params.uid) ? req.params.uid[0] : req.params.uid;
  const schema = z.object({ role: z.enum(["user", "admin"]) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid role", code: "VALIDATION_ERROR" });
    return;
  }
  if (uid === authedReq.user.uid) {
    res.status(409).json({ error: "Cannot change your own role", code: "SELF_ROLE_CHANGE" });
    return;
  }

  try {
    const reference = db.collection("users").doc(uid);
    const snapshot = await reference.get();
    if (!snapshot.exists) {
      res.status(404).json({ error: "User not found", code: "USER_NOT_FOUND" });
      return;
    }
    await reference.update({ role: parsed.data.role, updatedAt: new Date() });
    await writeAuditLog({
      actorUid: authedReq.user.uid,
      action: "admin_role_change",
      targetType: "user",
      targetId: uid,
      metadata: { role: parsed.data.role },
      requestId: (req as RequestContext).requestId
    }).catch(() => undefined);
    res.json({ ok: true, uid, role: parsed.data.role });
  } catch {
    res.status(500).json({ error: "Unable to change user role", code: "ADMIN_ROLE_FAILED" });
  }
});

router.get("/audit-logs", requireAdmin, async (req, res: Response) => {
  try {
    const action = typeof req.query.action === "string" ? req.query.action : undefined;
    const limit = typeof req.query.limit === "string" ? Number(req.query.limit) : 20;
    const safeLimit = Number.isInteger(limit) ? Math.min(Math.max(limit, 1), 100) : 20;
    const cursorId = typeof req.query.cursor === "string" ? req.query.cursor.trim() : "";
    let query = db.collection("audit_logs").orderBy("createdAt", "desc");
    if (action) query = db.collection("audit_logs").where("action", "==", action).orderBy("createdAt", "desc");
    if (cursorId) {
      const cursor = await db.collection("audit_logs").doc(cursorId).get();
      if (!cursor.exists) return res.status(400).json({ error: "Invalid cursor", code: "INVALID_CURSOR" });
      query = query.startAfter(cursor);
    }
    const snapshot = await query.limit(safeLimit + 1).get();
    const hasMore = snapshot.docs.length > safeLimit;
    const pageDocs = hasMore ? snapshot.docs.slice(0, safeLimit) : snapshot.docs;
    const logs = pageDocs.map((document) => {
      const data = document.data();
      return {
        id: document.id,
        actorUid: typeof data.actorUid === "string" ? data.actorUid : "",
        action: typeof data.action === "string" ? data.action : "",
        targetType: typeof data.targetType === "string" ? data.targetType : "",
        targetId: typeof data.targetId === "string" ? data.targetId : "",
        createdAt: data.createdAt ?? null
      };
    });
    res.json({ items: logs, nextCursor: hasMore ? pageDocs[pageDocs.length - 1]?.id ?? null : null });
  } catch {
    res.status(500).json({ error: "Unable to retrieve audit logs", code: "ADMIN_AUDIT_FAILED" });
  }
});

router.get("/metrics", requireAdmin, async (_req, res: Response) => {
  try {
    res.json(await getMetricsSummary());
  } catch {
    res.status(500).json({ error: "Unable to retrieve metrics", code: "ADMIN_METRICS_FAILED" });
  }
});

export default router;
