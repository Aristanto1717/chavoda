import { db, FieldValue } from "../lib/firebaseAdmin.js";

export type AuditAction =
  | "gift_send"
  | "withdrawal_request"
  | "withdrawal_approve"
  | "withdrawal_reject"
  | "admin_ledger_credit"
  | "pi_payment"
  | "pi_payment_create"
  | "pi_payment_verify"
  | "pi_ledger_credit"
  | "livekit_token_issue"
  | "admin_role_change"
  | "event_create"
  | "event_update"
  | "event_delete"
  | "mute_other"
  | "mute_all"
  | "unmute_other"
  | "kick"
  | "lock"
  | "approve"
  | "reject"
  | "appoint_moderator"
  | "invite"
  | "accept_invite"
  | "decline_invite"
  | "revoke_invite"
  | "locked_join_denied";

export interface AuditInput {
  actorUid: string;
  action: AuditAction;
  targetType: string;
  targetId: string;
  metadata?: Record<string, unknown>;
  requestId: string;
}

export async function writeAuditLog(input: AuditInput): Promise<string> {
  const reference = db.collection("audit_logs").doc();
  await reference.set({
    id: reference.id,
    actorUid: input.actorUid,
    action: input.action,
    targetType: input.targetType,
    targetId: input.targetId,
    metadata: input.metadata ?? null,
    requestId: input.requestId,
    createdAt: FieldValue.serverTimestamp()
  });
  return reference.id;
}
