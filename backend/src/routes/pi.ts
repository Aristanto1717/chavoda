import { Router, type Response } from "express";
import { z } from "zod";
import { db, FieldValue } from "../lib/firebaseAdmin.js";
import { requireAuth, type AuthedRequest } from "../middleware/auth.js";
import { financialRateLimit } from "../middleware/rateLimit.js";
import { adapters, adapterStatus } from "../services/adapters/index.js";
import { applyLedgerEntry } from "../services/ledgerService.js";
import { writeAuditLog } from "../services/auditService.js";
import type { RequestContext } from "../middleware/requestContext.js";
import { verifyAppCheck } from "../middleware/appCheck.js";

const router = Router();

const successfulPaymentStatuses = new Set(["success", "succeeded", "completed", "complete", "paid"]);

function piAmountToMinorUnits(amount: unknown): bigint | null {
  const raw = typeof amount === "number" ? String(amount) : typeof amount === "string" ? amount.trim() : "";
  if (!/^\d+(?:\.\d{1,6})?$/.test(raw)) return null;

  const [whole, fraction = ""] = raw.split(".");
  return BigInt(whole) * 1_000_000n + BigInt((fraction + "000000").slice(0, 6));
}

router.get("/status", requireAuth, (_req, res: Response) => {
  res.json({ enabled: adapterStatus.pi.enabled, stub: adapterStatus.pi.stub });
});

router.post("/payment", requireAuth, verifyAppCheck, financialRateLimit, async (req, res: Response) => {
  if (!adapterStatus.pi.enabled) {
    res.status(503).json({ error: "Pi adapter belum aktif", code: "PI_ADAPTER_DISABLED" });
    return;
  }

  const schema = z.object({
    amount: z.string().trim().regex(/^\d+(?:\.\d{1,6})?$/, "Amount must be a decimal string."),
    memo: z.string().trim().min(1).max(200),
    idempotencyKey: z.string().trim().min(8).max(128)
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid Pi payment request", code: "VALIDATION_ERROR", details: parsed.error.flatten() });
    return;
  }

  try {
    const authedReq = req as AuthedRequest;
    const result = await adapters.pi.createPayment({
      uid: authedReq.user.uid,
      amount: parsed.data.amount,
      memo: parsed.data.memo,
      idempotencyKey: parsed.data.idempotencyKey
    });
    if (!result.paymentId || result.paymentId.includes("/")) {
      res.status(502).json({ error: "Pi payment response is invalid", code: "PI_PAYMENT_INVALID" });
      return;
    }

    const paymentRef = db.collection("pi_payments").doc(result.paymentId);
    await db.runTransaction(async (transaction) => {
      const existing = await transaction.get(paymentRef);
      if (existing.exists) {
        const payment = existing.data() as FirebaseFirestore.DocumentData;
        if (
          payment.uid !== authedReq.user.uid
          || payment.amount !== parsed.data.amount
          || payment.memo !== parsed.data.memo
          || payment.idempotencyKey !== parsed.data.idempotencyKey
        ) {
          throw Object.assign(new Error("Payment ID is already associated with a different request."), { status: 409 });
        }
        return;
      }

      const now = FieldValue.serverTimestamp();
      transaction.set(paymentRef, {
        paymentId: result.paymentId,
        uid: authedReq.user.uid,
        amount: parsed.data.amount,
        memo: parsed.data.memo,
        idempotencyKey: parsed.data.idempotencyKey,
        status: result.status,
        createdAt: now,
        updatedAt: now
      });
    });

    await writeAuditLog({
      actorUid: authedReq.user.uid,
      action: "pi_payment_create",
      targetType: "pi_payment",
      targetId: result.paymentId,
      metadata: { amount: parsed.data.amount, status: result.status },
      requestId: (req as RequestContext).requestId
    }).catch(() => undefined);
    res.json(result);
  } catch (error) {
    const status = typeof error === "object" && error !== null && "status" in error
      ? Number((error as { status?: number }).status)
      : 502;
    res.status(status >= 400 && status <= 599 ? status : 502).json({
      error: error instanceof Error ? error.message : "Pi payment request unavailable",
      code: status === 409 ? "PI_PAYMENT_CONFLICT" : "PI_ADAPTER_ERROR"
    });
  }
});

router.post("/verify", requireAuth, verifyAppCheck, financialRateLimit, async (req, res: Response) => {
  if (!adapterStatus.pi.enabled) {
    res.status(503).json({ error: "Pi adapter belum aktif", code: "PI_ADAPTER_DISABLED" });
    return;
  }

  const schema = z.object({ paymentId: z.string().trim().min(1).max(128) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid Pi verification request", code: "VALIDATION_ERROR", details: parsed.error.flatten() });
    return;
  }

  try {
    const authedReq = req as AuthedRequest;
    const paymentRef = db.collection("pi_payments").doc(parsed.data.paymentId);
    const paymentSnapshot = await paymentRef.get();
    if (!paymentSnapshot.exists) {
      res.status(404).json({ error: "Pi payment not found", code: "PI_PAYMENT_NOT_FOUND" });
      return;
    }

    const payment = paymentSnapshot.data() as FirebaseFirestore.DocumentData;
    if (payment.uid !== authedReq.user.uid) {
      res.status(403).json({ error: "Pi payment belongs to another user", code: "PI_PAYMENT_FORBIDDEN" });
      return;
    }
    if (payment.status === "verified") {
      res.json({
        status: typeof payment.providerStatus === "string" ? payment.providerStatus : "completed",
        amount: payment.amount,
        stub: false,
        ledgerCredited: false,
        ledgerAlreadyCredited: true,
        successful: true
      });
      return;
    }
    if (payment.status === "failed") {
      res.status(409).json({ error: "Pi payment verification has failed", code: "PI_PAYMENT_FAILED" });
      return;
    }

    const result = await adapters.pi.verifyPayment(parsed.data.paymentId);
    const expectedAmount = piAmountToMinorUnits(payment.amount);
    const verifiedAmount = piAmountToMinorUnits(result.amount);
    if (expectedAmount === null || verifiedAmount === null || expectedAmount !== verifiedAmount) {
      await paymentRef.update({
        status: "failed",
        providerStatus: result.status,
        updatedAt: FieldValue.serverTimestamp()
      });
      res.status(409).json({ error: "Verified Pi payment amount does not match the requested amount", code: "PI_PAYMENT_AMOUNT_MISMATCH" });
      return;
    }

    const successful = successfulPaymentStatuses.has(result.status.toLowerCase());
    await writeAuditLog({
      actorUid: authedReq.user.uid,
      action: "pi_payment_verify",
      targetType: "pi_payment",
      targetId: parsed.data.paymentId,
      metadata: { status: result.status, successful },
      requestId: (req as RequestContext).requestId
    }).catch(() => undefined);

    if (!successful) {
      await paymentRef.update({
        status: "failed",
        providerStatus: result.status,
        updatedAt: FieldValue.serverTimestamp()
      });
      res.json({ ...result, ledgerCredited: false, successful: false });
      return;
    }

    const ledgerResult = await applyLedgerEntry({
      userId: authedReq.user.uid,
      type: "pi_asset",
      direction: "credit",
      amount: payment.amount as string,
      idempotencyKey: `pi:${parsed.data.paymentId}`,
      metadata: { piPaymentId: parsed.data.paymentId, status: result.status }
    });
    const alreadyCredited = typeof ledgerResult === "object"
      && "duplicated" in ledgerResult
      && ledgerResult.duplicated;

    await paymentRef.update({
      status: "verified",
      providerStatus: result.status,
      updatedAt: FieldValue.serverTimestamp()
    });

    if (!alreadyCredited) {
      await writeAuditLog({
        actorUid: authedReq.user.uid,
        action: "pi_ledger_credit",
        targetType: "ledger",
        targetId: `pi:${parsed.data.paymentId}`,
        metadata: { paymentId: parsed.data.paymentId, amount: payment.amount },
        requestId: (req as RequestContext).requestId
      }).catch(() => undefined);
    }
    res.json({
      ...result,
      ledgerCredited: !alreadyCredited,
      ledgerAlreadyCredited: alreadyCredited,
      successful: true
    });
  } catch {
    res.status(502).json({ error: "Pi payment verification unavailable", code: "PI_ADAPTER_ERROR" });
  }
});

export default router;
