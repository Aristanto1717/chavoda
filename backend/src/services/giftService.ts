import { db, FieldValue } from "../lib/firebaseAdmin.js";
import { notifyUser } from "../routes/notifications.js";

export const GIFT_IDS = ["love", "flower", "crown", "star", "diamond", "rocket"] as const;
export type GiftId = (typeof GIFT_IDS)[number];

export const GIFT_CATALOG: Record<GiftId, { name: string; priceCredit: number }> = {
  love: { name: "Love", priceCredit: 20 },
  flower: { name: "Flower", priceCredit: 20 },
  crown: { name: "Crown", priceCredit: 50 },
  star: { name: "Star", priceCredit: 100 },
  diamond: { name: "Diamond", priceCredit: 200 },
  rocket: { name: "Rocket", priceCredit: 500 }
};

export interface SendGiftInput {
  senderId: string;
  receiverId: string;
  giftId: GiftId;
  quantity: number;
  message?: string;
  idempotencyKey: string;
}

export interface SendGiftResult {
  ok: true;
  giftId: GiftId;
  quantity: number;
  total: number;
  senderBalance: number;
  receiverId: string;
  idempotencyKey: string;
}

export interface GiftServiceError extends Error {
  status: number;
}

function makeError(status: number, message: string): GiftServiceError {
  const error = new Error(message) as GiftServiceError;
  error.status = status;
  return error;
}

export async function sendGift(input: SendGiftInput): Promise<SendGiftResult> {
  if (input.senderId === input.receiverId) {
    throw makeError(403, "You cannot send a gift to yourself.");
  }
  if (!Number.isSafeInteger(input.quantity) || input.quantity < 1 || input.quantity > 99) {
    throw makeError(400, "Gift quantity must be an integer from 1 to 99.");
  }

  const gift = GIFT_CATALOG[input.giftId];
  if (!gift) throw makeError(400, "Unknown gift.");

  const total = gift.priceCredit * input.quantity;
  if (!Number.isSafeInteger(total)) {
    throw makeError(400, "Gift total exceeds the supported range.");
  }

  // The idempotency key owns the transaction marker and paired ledger document names.
  // This makes retries return the exact first result without changing wallets or ledger.
  const operationId = input.idempotencyKey;
  const outcome = await db.runTransaction(async (transaction) => {
    const operationRef = db.collection("gift_transactions").doc(operationId);
    const previousOperation = await transaction.get(operationRef);
    if (previousOperation.exists) {
      const previousData = previousOperation.data() as FirebaseFirestore.DocumentData;
      if (
        previousData.senderId !== input.senderId
        || previousData.receiverId !== input.receiverId
        || previousData.giftId !== input.giftId
        || previousData.quantity !== input.quantity
        || previousData.total !== total
      ) {
        throw makeError(409, "Idempotency key is already used by a different gift request.");
      }
      return { result: (previousData.response ?? previousData) as SendGiftResult, replayed: true };
    }

    const receiverUserRef = db.collection("users").doc(input.receiverId);
    const senderWalletRef = db.collection("wallets").doc(input.senderId);
    const receiverWalletRef = db.collection("wallets").doc(input.receiverId);

    // All reads happen before any writes to satisfy Firestore transaction requirements.
    const [receiverUser, senderWalletSnapshot, receiverWalletSnapshot] = await Promise.all([
      transaction.get(receiverUserRef),
      transaction.get(senderWalletRef),
      transaction.get(receiverWalletRef)
    ]);

    if (!receiverUser.exists) throw makeError(404, "Gift receiver was not found.");
    if (!senderWalletSnapshot.exists || !receiverWalletSnapshot.exists) {
      throw makeError(404, "A wallet for this gift transaction was not found.");
    }

    const senderWallet = senderWalletSnapshot.data() as FirebaseFirestore.DocumentData;
    const receiverWallet = receiverWalletSnapshot.data() as FirebaseFirestore.DocumentData;
    const senderBalance = typeof senderWallet.giftCredit === "number"
      ? senderWallet.giftCredit
      : senderWallet.giftCreditBalance;
    const receiverBalance = typeof receiverWallet.giftCredit === "number"
      ? receiverWallet.giftCredit
      : receiverWallet.giftCreditBalance;

    if (typeof senderBalance !== "number" || !Number.isSafeInteger(senderBalance) || senderBalance < 0) {
      throw makeError(500, "Sender wallet balance is invalid.");
    }
    if (typeof receiverBalance !== "number" || !Number.isSafeInteger(receiverBalance) || receiverBalance < 0) {
      throw makeError(500, "Receiver wallet balance is invalid.");
    }
    if (senderBalance < total) throw makeError(409, "Insufficient gift credit balance.");

    const nextSenderBalance = senderBalance - total;
    const nextReceiverBalance = receiverBalance + total;
    if (!Number.isSafeInteger(nextReceiverBalance)) {
      throw makeError(409, "Receiver gift credit balance exceeds the supported range.");
    }

    const senderLedgerId = `${operationId}:debit`;
    const receiverLedgerId = `${operationId}:credit`;
    const rewardLedgerId = `gift-reward:${receiverLedgerId}`;
    const rewardAmount = Math.floor(total / 10);
    const timestamp = FieldValue.serverTimestamp();

    transaction.update(senderWalletRef, { giftCredit: nextSenderBalance, updatedAt: timestamp });
    if (rewardAmount > 0) {
      const receiverRewardBalance = typeof receiverWallet.withdrawableReward === "number"
        ? receiverWallet.withdrawableReward
        : 0;
      if (!Number.isSafeInteger(receiverRewardBalance) || receiverRewardBalance < 0) {
        throw makeError(500, "Receiver reward balance is invalid.");
      }
      const nextReceiverRewardBalance = receiverRewardBalance + rewardAmount;
      if (!Number.isSafeInteger(nextReceiverRewardBalance)) {
        throw makeError(409, "Receiver reward balance exceeds the supported range.");
      }
      transaction.update(receiverWalletRef, {
        giftCredit: nextReceiverBalance,
        withdrawableReward: nextReceiverRewardBalance,
        updatedAt: timestamp
      });
    } else {
      transaction.update(receiverWalletRef, { giftCredit: nextReceiverBalance, updatedAt: timestamp });
    }

    // Paired ledger records and both wallet updates commit atomically; the transaction marker
    // stores the stable response for idempotent retries of this sender's request.
    transaction.set(db.collection("ledger").doc(senderLedgerId), {
      id: senderLedgerId,
      userId: input.senderId,
      type: "gift_credit",
      direction: "debit",
      amount: total,
      idempotencyKey: input.idempotencyKey,
      metadata: {
        giftId: input.giftId,
        quantity: input.quantity,
        receiverId: input.receiverId,
        message: input.message ?? null
      },
      createdAt: timestamp
    });
    transaction.set(db.collection("ledger").doc(receiverLedgerId), {
      id: receiverLedgerId,
      userId: input.receiverId,
      type: "gift_credit",
      direction: "credit",
      amount: total,
      idempotencyKey: input.idempotencyKey,
      metadata: {
        giftId: input.giftId,
        quantity: input.quantity,
        senderId: input.senderId,
        message: input.message ?? null
      },
      createdAt: timestamp
    });
    if (rewardAmount > 0) {
      transaction.set(db.collection("ledger").doc(rewardLedgerId), {
        id: rewardLedgerId,
        userId: input.receiverId,
        type: "reward",
        direction: "credit",
        amount: rewardAmount,
        idempotencyKey: rewardLedgerId,
        metadata: {
          rule: "gift_received",
          giftLedgerId: receiverLedgerId,
          giftAmount: total
        },
        createdAt: timestamp
      });
    }

    const result: SendGiftResult = {
      ok: true,
      giftId: input.giftId,
      quantity: input.quantity,
      total,
      senderBalance: nextSenderBalance,
      receiverId: input.receiverId,
      idempotencyKey: input.idempotencyKey
    };
    transaction.set(operationRef, {
      senderId: input.senderId,
      receiverId: input.receiverId,
      giftId: input.giftId,
      quantity: input.quantity,
      total,
      createdAt: timestamp,
      response: result
    });
    return { result, replayed: false };
  });

  if (!outcome.replayed) {
    try {
      const senderSnapshot = await db.collection("users").doc(input.senderId).get();
      const senderName = typeof senderSnapshot.data()?.displayName === "string"
        ? senderSnapshot.data()?.displayName as string
        : "Seseorang";
      await notifyUser(input.receiverId, {
        title: "Gift baru diterima",
        body: `Kamu menerima gift dari ${senderName}`,
        data: { type: "gift", giftId: input.giftId, senderId: input.senderId }
      });
    } catch {
      console.warn("[notification] Gift notification failed");
    }
  }

  return outcome.result;
}
