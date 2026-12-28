import { Router, type Response } from "express";
import { z } from "zod";
import { db } from "../lib/firebaseAdmin.js";
import { requireAdmin, requireAuth, type AuthedRequest } from "../middleware/auth.js";
import { approveWithdrawal, createWithdrawal, rejectWithdrawal } from "../services/withdrawalService.js";
import { notifyUser } from "./notifications.js";
import { financialRateLimit } from "../middleware/rateLimit.js";
import { writeAuditLog } from "../services/auditService.js";
import type { RequestContext } from "../middleware/requestContext.js";
import { verifyAppCheck } from "../middleware/appCheck.js";

const router = Router();

const withdrawalSchema = z.object({
  amount: z.number().int().positive().refine(Number.isSafeInteger),
  method: z.enum(["pi_wallet", "bank_transfer"]),
  accountRef: z.string().trim().min(1).max(120),
  idempotencyKey: z.string().trim().min(8).max(128).regex(/^[A-Za-z0-9._:-]+$/)
});

function sendServiceError(error: unknown, res: Response, fallback: string) {
  const status = typeof error === "object" && error !== null && "status" in error
    ? Number((error as { status?: number }).status)
    : 500;
  const message = error instanceof Error ? error.message : fallback;
  res.status(status >= 400 && status <= 599 ? status : 500).json({ error: message });
}

function maskLegacyAccountRef(value: string): string {
  const accountRef = value.trim();
  return accountRef.length <= 8 ? "****" : `${accountRef.slice(0, 4)}****${accountRef.slice(-4)}`;
}

function withdrawalResponse(id: string, data: FirebaseFirestore.DocumentData) {
  return {
    id,
    userId: data.userId,
    amount: data.amount,
    method: data.method,
    accountRefMasked: typeof data.accountRefMasked === "string"
      ? data.accountRefMasked
      : typeof data.accountRef === "string"
        ? maskLegacyAccountRef(data.accountRef)
        : "****",
    status: data.status,
    createdAt: data.createdAt ?? null,
    updatedAt: data.updatedAt ?? null,
    reason: data.reason ?? null
  };
}

router.post("/withdraw", requireAuth, verifyAppCheck, financialRateLimit, async (req, res: Response) => {
  const parsed = withdrawalSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid withdrawal request", details: parsed.error.flatten() });
    return;
  }

  try {
    const authedReq = req as AuthedRequest;
    const result = await createWithdrawal({
      userId: authedReq.user.uid,
      amount: parsed.data.amount,
      method: parsed.data.method,
      accountRef: parsed.data.accountRef,
      idempotencyKey: parsed.data.idempotencyKey
    });
    await writeAuditLog({
      actorUid: authedReq.user.uid,
      action: "withdrawal_request",
      targetType: "withdrawal_request",
      targetId: result.requestId,
      metadata: { amount: parsed.data.amount, method: parsed.data.method },
      requestId: (req as RequestContext).requestId
    }).catch(() => undefined);
    res.status(200).json(result);
  } catch (error) {
    sendServiceError(error, res, "Unable to create withdrawal request.");
  }
});

router.get("/withdrawals/me", requireAuth, async (req, res: Response) => {
  try {
    const authedReq = req as AuthedRequest;
    const snapshot = await db.collection("withdrawal_requests")
      .where("userId", "==", authedReq.user.uid)
      .orderBy("createdAt", "desc")
      .limit(20)
      .get();
    res.json(snapshot.docs.map((document) => withdrawalResponse(document.id, document.data())));
  } catch {
    res.status(500).json({ error: "Unable to retrieve withdrawal requests." });
  }
});

router.get("/withdrawals", requireAdmin, async (req, res: Response) => {
  try {
    let query = db.collection("withdrawal_requests")
      .orderBy("createdAt", "desc")
      .limit(50);

    if (typeof req.query.status === "string" && ["pending", "approved", "rejected"].includes(req.query.status)) {
      query = db.collection("withdrawal_requests")
        .where("status", "==", req.query.status)
        .orderBy("createdAt", "desc")
        .limit(50);
    }

    const snapshot = await query.get();
    res.json(snapshot.docs.map((document) => withdrawalResponse(document.id, document.data())));
  } catch {
    res.status(500).json({ error: "Unable to retrieve withdrawal requests." });
  }
});

router.post("/withdrawals/:id/approve", requireAdmin, async (req, res: Response) => {
  try {
    const authedReq = req as AuthedRequest;
    const requestId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    const requestSnapshot = await db.collection("withdrawal_requests").doc(requestId).get();
    const userId = typeof requestSnapshot.data()?.userId === "string" ? requestSnapshot.data()?.userId as string : "";
    const result = await approveWithdrawal(requestId, authedReq.user.uid);
    if (userId) {
      try { await notifyUser(userId, { title: "Penarikan disetujui", body: "Permintaan withdrawal reward kamu telah disetujui.", data: { type: "withdrawal_approved", requestId } }); } catch { /* notification is best-effort */ }
    }
    await writeAuditLog({
      actorUid: authedReq.user.uid,
      action: "withdrawal_approve",
      targetType: "withdrawal_request",
      targetId: requestId,
      metadata: { status: "approved", amount: requestSnapshot.data()?.amount, method: requestSnapshot.data()?.method },
      requestId: (req as RequestContext).requestId
    }).catch(() => undefined);
    res.status(200).json(result);
  } catch (error) {
    sendServiceError(error, res, "Unable to approve withdrawal request.");
  }
});

router.post("/withdrawals/:id/reject", requireAdmin, async (req, res: Response) => {
  const schema = z.object({ reason: z.string().trim().max(200).optional() });
  const parsed = schema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid rejection request", details: parsed.error.flatten() });
    return;
  }

  try {
    const authedReq = req as AuthedRequest;
    const requestId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    const requestSnapshot = await db.collection("withdrawal_requests").doc(requestId).get();
    const userId = typeof requestSnapshot.data()?.userId === "string" ? requestSnapshot.data()?.userId as string : "";
    const result = await rejectWithdrawal(requestId, authedReq.user.uid, parsed.data.reason);
    if (userId) {
      try { await notifyUser(userId, { title: "Penarikan ditolak", body: "Permintaan withdrawal ditolak dan reward dikembalikan.", data: { type: "withdrawal_rejected", requestId } }); } catch { /* notification is best-effort */ }
    }
    await writeAuditLog({
      actorUid: authedReq.user.uid,
      action: "withdrawal_reject",
      targetType: "withdrawal_request",
      targetId: requestId,
      metadata: {
        status: "rejected",
        reasonPresent: parsed.data.reason ? true : false,
        reason: parsed.data.reason?.trim() || null,
        amount: requestSnapshot.data()?.amount,
        method: requestSnapshot.data()?.method
      },
      requestId: (req as RequestContext).requestId
    }).catch(() => undefined);
    res.status(200).json(result);
  } catch (error) {
    sendServiceError(error, res, "Unable to reject withdrawal request.");
  }
});

export default router;
