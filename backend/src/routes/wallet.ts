import { Router } from "express";
import type { Response } from "express";
import { z } from "zod";
import { db } from "../lib/firebaseAdmin.js";
import { requireAuth, type AuthedRequest } from "../middleware/auth.js";
import { applyLedgerEntry, getWallet } from "../services/ledgerService.js";
import { financialRateLimit } from "../middleware/rateLimit.js";
import { writeAuditLog } from "../services/auditService.js";
import type { RequestContext } from "../middleware/requestContext.js";

const router = Router();

router.get("/me", requireAuth, async (req, res: Response) => {
  try {
    const authedReq = req as AuthedRequest;
    const wallet = await getWallet(authedReq.user.uid);
    if (!wallet) {
      res.status(404).json({ error: "Wallet not found" });
      return;
    }

    res.json({
      userId: typeof wallet.userId === "string" ? wallet.userId : authedReq.user.uid,
      giftCredit: typeof wallet.giftCredit === "number"
        ? wallet.giftCredit
        : typeof wallet.giftCreditBalance === "number"
          ? wallet.giftCreditBalance
          : 0,
      piAsset: typeof wallet.piAsset === "string"
        ? wallet.piAsset
        : typeof wallet.piAsset === "number"
          ? String(wallet.piAsset)
          : "0",
      withdrawableReward: typeof wallet.withdrawableReward === "number"
        ? wallet.withdrawableReward
        : typeof wallet.rewardAvailable === "number"
          ? wallet.rewardAvailable
          : 0,
      updatedAt: wallet.updatedAt ?? null
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to read wallet";
    res.status(500).json({ error: message });
  }
});

const ledgerLimitSchema = z.coerce.number().int().min(1).max(100).default(20);

function toIsoString(value: unknown): string {
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value.toISOString();
  if (typeof value === "string") {
    const date = new Date(value);
    if (!Number.isNaN(date.getTime())) return date.toISOString();
  }
  if (typeof value === "object" && value !== null && "toDate" in value) {
    const toDate = value.toDate;
    if (typeof toDate === "function") {
      const date: unknown = toDate.call(value);
      if (date instanceof Date && !Number.isNaN(date.getTime())) return date.toISOString();
    }
  }
  throw new Error("Ledger entry has an invalid createdAt timestamp.");
}

router.get("/ledger", requireAuth, async (req, res: Response) => {
  const parsedLimit = ledgerLimitSchema.safeParse(req.query.limit);
  if (!parsedLimit.success) {
    res.status(400).json({ error: "Invalid limit", details: parsedLimit.error.flatten() });
    return;
  }

  const authedReq = req as AuthedRequest;
  try {
    const snapshot = await db.collection("ledger")
      .where("userId", "==", authedReq.user.uid)
      .orderBy("createdAt", "desc")
      .limit(parsedLimit.data)
      .get();

    const entries = snapshot.docs.map((document) => {
      const data = document.data();
      return {
        id: document.id,
        type: data.type,
        direction: data.direction,
        amount: data.amount,
        createdAt: toIsoString(data.createdAt),
        metadata: data.metadata ?? null
      };
    });

    res.json(entries);
  } catch {
    res.status(500).json({ error: "Unable to retrieve ledger history" });
  }
});

const numericStringSchema = z.string().trim().regex(/^\d+(?:\.\d+)?$/, "Amount string must be numeric.");
const ledgerSchema = z.object({
  userId: z.string().trim().min(1),
  type: z.enum(["gift_credit", "pi_asset", "reward"]),
  direction: z.enum(["credit", "debit"]),
  amount: z.union([z.number().positive().finite(), numericStringSchema]),
  idempotencyKey: z.string().trim().min(8).max(200),
  metadata: z.record(z.string(), z.unknown()).optional()
});

router.post("/ledger", requireAuth, financialRateLimit, async (req, res: Response) => {
  try {
    const authedReq = req as AuthedRequest;
    const parsed = ledgerSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid ledger entry", details: parsed.error.flatten() });
      return;
    }

    const userSnapshot = await db.collection("users").doc(authedReq.user.uid).get();
    if (!userSnapshot.exists || userSnapshot.data()?.role !== "admin") {
      res.status(403).json({ error: "Admin role required" });
      return;
    }

    const result = await applyLedgerEntry({
      userId: parsed.data.userId,
      type: parsed.data.type,
      direction: parsed.data.direction,
      amount: parsed.data.amount,
      idempotencyKey: parsed.data.idempotencyKey,
      metadata: parsed.data.metadata
    });

    if (parsed.data.direction === "credit") {
      await writeAuditLog({ actorUid: authedReq.user.uid, action: "admin_ledger_credit", targetType: "ledger", targetId: parsed.data.idempotencyKey, metadata: { userId: parsed.data.userId, type: parsed.data.type, amount: parsed.data.amount }, requestId: (req as RequestContext).requestId }).catch(() => undefined);
    }
    res.json(result);
  } catch (error) {
    const status = typeof error === "object" && error !== null && "status" in error
      ? Number((error as { status?: number }).status)
      : 500;
    const message = error instanceof Error ? error.message : "Unable to apply ledger entry";
    res.status(status >= 400 && status <= 599 ? status : 500).json({ error: message });
  }
});

export default router;
