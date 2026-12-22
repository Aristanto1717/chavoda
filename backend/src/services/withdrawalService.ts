import { db, FieldValue } from "../lib/firebaseAdmin.js";
import { createHash } from "node:crypto";

export type WithdrawalMethod = "pi_wallet" | "bank_transfer";
export type WithdrawalStatus = "pending" | "approved" | "rejected";

export interface WithdrawalServiceError extends Error { status: number }

function makeError(status: number, message: string): WithdrawalServiceError {
  const error = new Error(message) as WithdrawalServiceError;
  error.status = status;
  return error;
}

export interface CreateWithdrawalInput {
  userId: string;
  amount: number;
  method: WithdrawalMethod;
  accountRef: string;
  idempotencyKey: string;
}

export async function createWithdrawal(input: CreateWithdrawalInput) {
  if (!Number.isSafeInteger(input.amount) || input.amount <= 0) {
    throw makeError(400, "Amount must be a positive integer.");
  }
  if (input.method !== "pi_wallet" && input.method !== "bank_transfer") {
    throw makeError(400, "Invalid withdrawal method.");
  }
  if (!input.accountRef.trim() || input.accountRef.trim().length > 120) {
    throw makeError(400, "accountRef must contain 1 to 120 characters.");
  }
  if (!input.idempotencyKey?.trim() || input.idempotencyKey.length < 8) {
    throw makeError(400, "idempotencyKey must contain at least 8 characters.");
  }

  const requestRef = db.collection("withdrawal_requests").doc();
  const normalizedAccountRef = input.accountRef.trim();
  const accountRefHash = createHash("sha256").update(normalizedAccountRef).digest("hex");
  return db.runTransaction(async (transaction) => {
    const ledgerRef = db.collection("ledger").doc(input.idempotencyKey);
    const existingLedger = await transaction.get(ledgerRef);
    if (existingLedger.exists) {
      const ledger = existingLedger.data() as FirebaseFirestore.DocumentData;
      const ledgerMetadata = ledger.metadata as FirebaseFirestore.DocumentData | undefined;
      if (
        ledger.userId !== input.userId
        || ledger.amount !== input.amount
        || ledger.type !== "reward"
        || ledger.direction !== "debit"
        || ledgerMetadata?.method !== input.method
        || ledgerMetadata?.accountRefHash !== accountRefHash
      ) {
        throw makeError(409, "Idempotency key is already used by a different withdrawal request.");
      }
      if (ledger.response && typeof ledger.response === "object") {
        return ledger.response as {
          ok: true;
          requestId: string;
          status: "pending";
          remainingReward: number;
        };
      }
      const metadata = ledger.metadata as FirebaseFirestore.DocumentData | undefined;
      const requestId = typeof metadata?.withdrawalRequestId === "string"
        ? metadata.withdrawalRequestId
        : typeof (ledger.requestId) === "string"
          ? ledger.requestId
          : "";
      const remainingReward = typeof metadata?.remainingReward === "number"
        ? metadata.remainingReward
        : 0;
      return { ok: true, requestId, status: "pending" as const, remainingReward };
    }

    const walletRef = db.collection("wallets").doc(input.userId);
    const walletSnapshot = await transaction.get(walletRef);
    if (!walletSnapshot.exists) throw makeError(404, "Wallet not found.");

    const wallet = walletSnapshot.data() as FirebaseFirestore.DocumentData;
    const balance = typeof wallet.withdrawableReward === "number" ? wallet.withdrawableReward : 0;
    if (!Number.isSafeInteger(balance) || balance < 0) {
      throw makeError(500, "Withdrawable reward balance is invalid.");
    }
    if (balance < input.amount) throw makeError(409, "Insufficient withdrawable reward balance.");

    const remainingReward = balance - input.amount;
    const now = FieldValue.serverTimestamp();

    transaction.update(walletRef, { withdrawableReward: remainingReward, updatedAt: now });
    transaction.set(requestRef, {
      id: requestRef.id,
      userId: input.userId,
      amount: input.amount,
      method: input.method,
      accountRef: normalizedAccountRef,
      status: "pending",
      createdAt: now,
      updatedAt: now,
      idempotencyKey: input.idempotencyKey
    });
    const result = { ok: true as const, requestId: requestRef.id, status: "pending" as const, remainingReward };
    transaction.set(ledgerRef, {
      id: input.idempotencyKey,
      userId: input.userId,
      type: "reward",
      direction: "debit",
      amount: input.amount,
      idempotencyKey: input.idempotencyKey,
      requestId: requestRef.id,
      metadata: {
        withdrawalRequestId: requestRef.id,
        method: input.method,
        accountRefHash,
        remainingReward
      },
      response: result,
      createdAt: now
    });

    return result;
  });
}

export async function approveWithdrawal(requestId: string, adminId: string) {
  const requestRef = db.collection("withdrawal_requests").doc(requestId);
  return db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(requestRef);
    if (!snapshot.exists) throw makeError(404, "Withdrawal request not found.");
    const request = snapshot.data() as FirebaseFirestore.DocumentData;
    if (request.status !== "pending") throw makeError(409, "Withdrawal request is no longer pending.");

    const now = FieldValue.serverTimestamp();
    transaction.update(requestRef, { status: "approved", approvedBy: adminId, approvedAt: now, updatedAt: now });
    return { ok: true, requestId, status: "approved" as const };
  });
}

export async function rejectWithdrawal(requestId: string, adminId: string, reason?: string) {
  const requestRef = db.collection("withdrawal_requests").doc(requestId);
  return db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(requestRef);
    if (!snapshot.exists) throw makeError(404, "Withdrawal request not found.");
    const request = snapshot.data() as FirebaseFirestore.DocumentData;
    if (request.status !== "pending") throw makeError(409, "Withdrawal request is no longer pending.");

    const userId = typeof request.userId === "string" ? request.userId : "";
    const amount = typeof request.amount === "number" ? request.amount : 0;
    if (!userId || !Number.isSafeInteger(amount) || amount <= 0) {
      throw makeError(500, "Withdrawal request contains invalid data.");
    }

    const walletRef = db.collection("wallets").doc(userId);
    const walletSnapshot = await transaction.get(walletRef);
    if (!walletSnapshot.exists) throw makeError(404, "Wallet not found.");

    const wallet = walletSnapshot.data() as FirebaseFirestore.DocumentData;
    const balance = typeof wallet.withdrawableReward === "number" ? wallet.withdrawableReward : 0;
    const refundedBalance = balance + amount;
    if (!Number.isSafeInteger(refundedBalance)) throw makeError(409, "Reward balance exceeds the supported range.");

    const refundKey = `refund:${requestId}`;
    const refundLedgerRef = db.collection("ledger").doc(refundKey);
    const existingRefund = await transaction.get(refundLedgerRef);
    if (existingRefund.exists) throw makeError(409, "Withdrawal refund has already been applied.");

    const now = FieldValue.serverTimestamp();
    transaction.update(walletRef, { withdrawableReward: refundedBalance, updatedAt: now });
    transaction.set(refundLedgerRef, {
      id: refundKey,
      userId,
      type: "reward",
      direction: "credit",
      amount,
      idempotencyKey: refundKey,
      metadata: { withdrawalRequestId: requestId, method: request.method, reason: reason?.trim() || null },
      createdAt: now
    });
    transaction.update(requestRef, {
      status: "rejected",
      rejectedBy: adminId,
      rejectedAt: now,
      reason: reason?.trim() || null,
      updatedAt: now
    });

    return { ok: true, requestId, status: "rejected" as const, refundedBalance };
  });
}
