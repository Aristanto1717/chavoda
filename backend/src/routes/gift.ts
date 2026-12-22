import { Router } from "express";
import type { Response } from "express";
import { z } from "zod";
import { requireAuth, type AuthedRequest } from "../middleware/auth.js";
import { GIFT_CATALOG, GIFT_IDS, sendGift } from "../services/giftService.js";
import { financialRateLimit } from "../middleware/rateLimit.js";
import { writeAuditLog } from "../services/auditService.js";
import type { RequestContext } from "../middleware/requestContext.js";
import { verifyAppCheck } from "../middleware/appCheck.js";

const router = Router();
const giftRequestSchema = z.object({
  receiverId: z.string().trim().min(1).max(128),
  giftId: z.enum(GIFT_IDS),
  quantity: z.number().refine(Number.isSafeInteger).int().min(1).max(99).default(1),
  message: z.string().trim().max(200).optional(),
  idempotencyKey: z.string().trim().min(8).max(128).regex(/^[A-Za-z0-9._:-]+$/)
});

router.get("/catalog", requireAuth, (_req, res: Response) => {
  res.json(Object.entries(GIFT_CATALOG).map(([id, gift]) => ({ id, ...gift })));
});

router.post("/send", requireAuth, verifyAppCheck, financialRateLimit, async (req, res: Response) => {
  const parsed = giftRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid gift request", details: parsed.error.flatten() });
    return;
  }

  const authedReq = req as AuthedRequest;
  try {
    const result = await sendGift({
      senderId: authedReq.user.uid,
      receiverId: parsed.data.receiverId,
      giftId: parsed.data.giftId,
      quantity: parsed.data.quantity,
      message: parsed.data.message,
      idempotencyKey: parsed.data.idempotencyKey
    });
    await writeAuditLog({
      actorUid: authedReq.user.uid,
      action: "gift_send",
      targetType: "gift_transaction",
      targetId: result.idempotencyKey,
      metadata: { receiverId: result.receiverId, giftId: result.giftId, quantity: result.quantity, total: result.total },
      requestId: (req as RequestContext).requestId
    }).catch(() => undefined);
    res.status(200).json(result);
  } catch (error) {
    const status = typeof error === "object" && error !== null && "status" in error
      ? Number((error as { status?: number }).status)
      : 500;
    const message = error instanceof Error ? error.message : "Unable to send gift.";
    res.status(status >= 400 && status <= 599 ? status : 500).json({ error: message });
  }
});

export default router;
