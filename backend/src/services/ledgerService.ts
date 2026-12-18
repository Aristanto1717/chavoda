import { db, FieldValue } from "../lib/firebaseAdmin.js";

export type LedgerAssetType = "gift_credit" | "pi_asset" | "reward";
export type LedgerDirection = "credit" | "debit";

export interface LedgerEntryInput {
  userId: string;
  type: LedgerAssetType;
  direction: LedgerDirection;
  amount: number | string;
  idempotencyKey: string;
  metadata?: Record<string, unknown>;
}

export interface LedgerServiceError extends Error {
  status: number;
}

export type LedgerEntryResult =
  | { duplicated: true; entry: FirebaseFirestore.DocumentData }
  | FirebaseFirestore.DocumentData;

function makeError(status: number, message: string): LedgerServiceError {
  const error = new Error(message) as LedgerServiceError;
  error.status = status;
  return error;
}

const PI_SCALE = 6n;
const PI_SCALE_FACTOR = 1000000n;

function piToMinorUnits(amount: number | string): bigint {
  const raw = typeof amount === "number" ? String(amount) : amount.trim();
  if (!/^\d+(?:\.\d+)?$/.test(raw)) {
    throw makeError(400, "PI asset amount must be a non-negative decimal string or number.");
  }

  const [wholeText, fractionalText = ""] = raw.split(".");
  if (fractionalText.length > Number(PI_SCALE)) {
    throw makeError(400, "PI asset amount supports at most 6 decimal places.");
  }

  const whole = BigInt(wholeText || "0");
  const fraction = (fractionalText + "000000").slice(0, Number(PI_SCALE));
  return whole * PI_SCALE_FACTOR + BigInt(fraction);
}

function minorUnitsToPi(amount: bigint): string {
  const whole = amount / PI_SCALE_FACTOR;
  const fraction = (amount % PI_SCALE_FACTOR).toString().padStart(Number(PI_SCALE), "0");
  return `${whole}.${fraction}`;
}

function parseSimpleAmount(amount: number | string): number {
  if (typeof amount === "number") {
    if (!Number.isSafeInteger(amount) || amount < 0) {
      throw makeError(400, "Gift credit and reward amounts must be non-negative safe integers.");
    }
    return amount;
  }

  if (!/^\d+$/.test(amount.trim())) {
    throw makeError(400, "Gift credit and reward amounts must be non-negative integers.");
  }

  const value = Number(amount);
  if (!Number.isSafeInteger(value)) {
    throw makeError(400, "Gift credit and reward amounts exceed the safe integer limit.");
  }
  return value;
}

export async function applyLedgerEntry(
  input: LedgerEntryInput
): Promise<LedgerEntryResult> {
  if (!input.idempotencyKey?.trim()) {
    throw makeError(400, "idempotencyKey is required.");
  }

  return db.runTransaction(async (transaction) => {
    const ledgerRef = db.collection("ledger").doc(input.idempotencyKey);
    const existingLedger = await transaction.get(ledgerRef);
    if (existingLedger.exists) {
      console.log("[ledger] idempotent hit", input.idempotencyKey);
      return {
        duplicated: true,
        entry: existingLedger.data() as FirebaseFirestore.DocumentData
      };
    }

    const walletRef = db.collection("wallets").doc(input.userId);
    const walletSnapshot = await transaction.get(walletRef);
    if (!walletSnapshot.exists) {
      throw makeError(404, "Wallet not found.");
    }

    const wallet = walletSnapshot.data() as FirebaseFirestore.DocumentData;
    let walletUpdate: FirebaseFirestore.DocumentData;

    if (input.type === "pi_asset") {
      const amountMinor = piToMinorUnits(input.amount);
      const currentRaw = typeof wallet.piAsset === "string" ? wallet.piAsset : "0.000000";
      const currentMinor = piToMinorUnits(currentRaw);
      const nextMinor = input.direction === "credit"
        ? currentMinor + amountMinor
        : currentMinor - amountMinor;

      if (nextMinor < 0n) {
        throw makeError(409, "Insufficient PI asset balance.");
      }
      walletUpdate = { piAsset: minorUnitsToPi(nextMinor) };
    } else {
      const amount = parseSimpleAmount(input.amount);
      const field = input.type === "gift_credit" ? "giftCredit" : "withdrawableReward";
      const current = typeof wallet[field] === "number" ? wallet[field] as number : 0;
      const next = input.direction === "credit" ? current + amount : current - amount;

      if (!Number.isSafeInteger(next)) {
        throw makeError(400, "Wallet balance exceeds the safe integer limit.");
      }
      if (next < 0) {
        throw makeError(
          409,
          input.type === "gift_credit"
            ? "Insufficient gift credit balance."
            : "Insufficient withdrawable reward balance."
        );
      }
      walletUpdate = { [field]: next };
    }

    const ledgerData = {
      id: input.idempotencyKey,
      userId: input.userId,
      type: input.type,
      direction: input.direction,
      amount: input.amount,
      idempotencyKey: input.idempotencyKey,
      metadata: input.metadata ?? null,
      createdAt: FieldValue.serverTimestamp()
    };

    transaction.update(walletRef, {
      ...walletUpdate,
      updatedAt: FieldValue.serverTimestamp()
    });
    transaction.set(ledgerRef, ledgerData);

    return ledgerData;
  });
}

export async function getWallet(
  userId: string
): Promise<FirebaseFirestore.DocumentData | null> {
  const snapshot = await db.collection("wallets").doc(userId).get();
  return snapshot.exists ? snapshot.data() as FirebaseFirestore.DocumentData : null;
}
