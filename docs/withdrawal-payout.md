# Manual Withdrawal Payout Process

This document describes the operational process for reward withdrawals. It does not change payout code or financial boundaries.

## Financial state flow

Every request follows these states:

```text
user request
  -> pending
  -> reward hold/debit
  -> admin review
  -> approved + manual payout
  -> payout evidence recorded

or

user request
  -> pending
  -> admin reject
  -> compensating refund/credit
  -> rejected
```

### 1. Request

The user submits a positive integer `amount`, a method (`pi_wallet` or `bank_transfer`), an account reference, and an idempotency key.

The backend:

1. Validates the request.
2. Verifies the user's Firebase-authenticated identity.
3. Uses the idempotency key to prevent repeated holds for the same withdrawal.
4. Creates `withdrawal_requests/{requestId}` with `status: "pending"`.
5. Debits the withdrawable reward wallet and creates a reward ledger debit.

The account reference is stored as:

- a masked reference for operational display;
- a salted hash for idempotency/reconciliation;
- encrypted ciphertext, IV, and authentication tag.

Raw account references must not be added to audit metadata or chat.

### 2. Hold

A submitted and pending withdrawal is already held. It must not also be available in the user's withdrawable reward balance.

Operators reconcile:

- `wallets/{uid}.withdrawableReward`
- the original reward debit in `ledger`
- `withdrawal_requests/{requestId}`
- the `idempotencyKey`

Do not directly edit wallet or ledger documents.

### 3. Approval

Only a backend-authenticated account with the `admin` role may call the withdrawal approve endpoint. Role checks are enforced by `requireAdmin`; an ordinary user or client-side role claim is not sufficient.

Approval:

- changes `status` to `approved`;
- records `approvedBy` with the admin Firebase UID;
- records `approvedAt`;
- does not itself transfer external money.

Approval authorizes review; it does not prove an external payout was sent.

### 4. Manual payout

After approval, an authorized finance operator executes the payout through the approved external payment channel:

- Pi wallet method: use the existing verified Pi payout process, if enabled and permitted.
- Bank transfer method: use the approved bank payout channel.

Before sending funds, verify:

- request ID and amount;
- beneficiary identity and masked account reference;
- user UID;
- withdrawal method;
- pending/approved status;
- no duplicate approval or existing payout;
- current external payout limits and policy.

If a second operator is available, use dual control: one person approves the request and another executes the transfer. The approver must not be the sole operator for a high-risk payout.

### 5. Record payout evidence

The current code does not create a ledger entry for external payout completion. The external transfer reference and payer evidence must therefore be stored in an existing safe audit/operational record and associated with the withdrawal request.

Recommended operational metadata:

```text
withdrawalRequestId
requestId
userId
amount
method
payoutReference
payoutChannel
payoutDate
operatorUid
reviewerUid
status
```

Do not store:

- raw account numbers;
- bank login credentials;
- wallet seed phrases;
- Pi API credentials;
- service-account keys;
- screenshots containing sensitive account or authentication data.

Use the audit log for approval/rejection events:

- `withdrawal_request`
- `withdrawal_approve`
- `withdrawal_reject`

For a manual payout completion record, use a documented audit action and non-secret metadata, or attach evidence to an approved financial operations ticket associated with `withdrawal_requests/{requestId}`. The payout reference must be unique and usable for reconciliation.

Never alter `withdrawal_requests` or `ledger` directly through the Firebase Console to mark payout complete.

## Dual approval

The minimum operational segregation is:

| Action | Required role |
|---|---|
| User submits request | Authenticated user |
| Admin approves/rejects request | Admin |
| External transfer executed | Authorized finance operator |
| Payout evidence reconciled | Second reviewer or finance operator |

For significant, unusual, or first-time payouts, require two independent operators:

1. Reviewer verifies request and beneficiary.
2. Payer executes the transfer.
3. Reconciler confirms ledger, withdrawal status, and external reference.

## Reconciliation

Use a daily reconciliation report comparing:

1. Pending withdrawal requests.
2. Approved but not externally paid requests.
3. Rejected/refunded requests.
4. Reward debit ledger entries.
5. Compensating refund ledger entries.
6. External payout provider/bank reference list.

For every approved payout:

- one withdrawal request;
- one approved admin audit entry;
- one original reward hold/debit;
- one external payout reference;
- one reconciliation reviewer;
- no duplicate payout.

For every rejection or failed payout:

- one rejected withdrawal status;
- one rejection audit entry;
- one refund compensation ledger entry;
- one restored withdrawable reward balance.

## Reject and rollback

A pending request may be rejected by an admin. The rejection service:

1. verifies the request is still pending;
2. reads the request amount and Firebase UID;
3. restores the withdrawable reward balance;
4. creates the idempotency key `refund:{requestId}`;
5. creates a compensating reward credit ledger entry;
6. updates the status to `rejected`;
7. records the rejecting admin UID and rejection reason metadata;
8. sends a best-effort notification.

The refund idempotency key prevents duplicate refund ledger entries. Do not manually add wallet credits or delete refund records.

If an external payout fails after approval:

1. stop the payout workflow;
2. preserve the external failure reference;
3. keep the request under operational review;
4. use the rejection/refund route only through the approved backend process;
5. reconcile and document the final state;
6. do not mark the wallet balance as restored by direct Firestore edit.

## Risk controls

| Risk | Control |
|---|---|
| Duplicate request | idempotency key and ledger replay check |
| Duplicate payout | unique payout reference and reconciliation before transfer |
| Unauthorized approval | `requireAdmin` server-side role check |
| Account mismatch | masked reference plus salted hash and encrypted account data |
| Direct balance mutation | backend Admin SDK only; no client or Console mutation |
| Ledger tampering | immutable ledger entries; use compensating/refund entries |
| Secret exposure | never audit or log raw account refs, tokens, or credentials |
| Approval fraud | separate approver, payer, and reconciliation duties |
| Payout after rejection | reject status must be checked before transfer |

## Stop conditions

Stop payout operations if:

- request status is not `pending` or `approved` as applicable;
- approval actor or role cannot be verified;
- account reference is inconsistent or cannot be reviewed safely;
- ledger hold and wallet hold do not reconcile;
- payout reference already exists;
- external payout channel is unavailable or abnormal;
- audit evidence or operator identity is missing;
- direct Firestore balance/ledger mutation has occurred.
