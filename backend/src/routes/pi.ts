import { Router, type Response } from "express";
import { z } from "zod";
import { requireAuth, type AuthedRequest } from "../middleware/auth.js";
import { financialRateLimit } from "../middleware/rateLimit.js";
import { adapters, adapterStatus } from "../services/adapters/index.js";
import { applyLedgerEntry } from "../services/ledgerService.js";
import { writeAuditLog } from "../services/auditService.js";
import type { RequestContext } from "../middleware/requestContext.js";
import { verifyAppCheck } from "../middleware/appCheck.js";

const router = Router();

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
    await writeAuditLog({
      actorUid: authedReq.user.uid,
      action: "pi_payment_create",
      targetType: "pi_payment",
      targetId: result.paymentId,
      metadata: { amount: parsed.data.amount, status: result.status },
      requestId: (req as RequestContext).requestId
    }).catch(() => undefined);
    res.json(result);
  } catch {
    res.status(502).json({ error: "Pi payment request unavailable", code: "PI_ADAPTER_ERROR" });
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
    const result = await adapters.pi.verifyPayment(parsed.data.paymentId);
    const successful = ["success", "succeeded", "completed", "complete", "paid"].includes(result.status.toLowerCase());
    await writeAuditLog({
      actorUid: authedReq.user.uid,
      action: "pi_payment_verify",
      targetType: "pi_payment",
      targetId: parsed.data.paymentId,
      metadata: { status: result.status, successful },
      requestId: (req as RequestContext).requestId
    }).catch(() => undefined);

    if (successful) {
      const ledgerResult = await applyLedgerEntry({
        userId: authedReq.user.uid,
        type: "pi_asset",
        direction: "credit",
        amount: result.amount,
        idempotencyKey: `pi:${parsed.data.paymentId}`,
        metadata: { piPaymentId: parsed.data.paymentId, status: result.status }
      });
      const alreadyCredited = typeof ledgerResult === "object"
        && "duplicated" in ledgerResult
        && ledgerResult.duplicated;
      if (!alreadyCredited) {
        await writeAuditLog({
          actorUid: authedReq.user.uid,
          action: "pi_ledger_credit",
          targetType: "ledger",
          targetId: `pi:${parsed.data.paymentId}`,
          metadata: { paymentId: parsed.data.paymentId, amount: result.amount },
          requestId: (req as RequestContext).requestId
        }).catch(() => undefined);
      }
      res.json({
        ...result,
        ledgerCredited: !alreadyCredited,
        ledgerAlreadyCredited: alreadyCredited,
        successful: true
      });
      return;
    }
    res.json({ ...result, ledgerCredited: successful });
  } catch {
    res.status(502).json({ error: "Pi payment verification unavailable", code: "PI_ADAPTER_ERROR" });
  }
});

export default router;
