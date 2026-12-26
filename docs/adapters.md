# Chavoda Service Adapters

The adapter layer is in `backend/src/services/adapters/`. Adapters provide stable interfaces while implementations remain disabled or stubbed until production credentials and product flows are approved.

## Feature flags

All flags default to `false`:

- `FEATURE_PI_ENABLED=true`
- `FEATURE_LIVEKIT_ENABLED=true`
- `FEATURE_NOTIFICATIONS_ENABLED=true`

Disabled adapters throw `AdapterDisabledError`. LiveKit and Pi implementations must not be enabled without a reviewed external integration.

## Pi Adapter

`piAdapter.ts` exposes `getBalance`, `createPayment`, and `verifyPayment`. The current implementation does not call external Pi APIs. When enabled in the future, payment-related balance mutation must still be performed only by the backend, inside a Firestore transaction, with ledger entries and idempotency keys. Never trust a frontend payment callback.

## LiveKit Adapter

`livekitAdapter.ts` exposes room creation, token creation, and room ending. The stub implementation returns `stub-` values and a stub URL. LiveKit secrets must remain server-side and must never be returned or logged.

## Notification Adapter

`notificationAdapter.ts` stores enabled notifications in `notifications/{uid}/items/{notificationId}`. It supports send, mark-read, and list operations. This collection has no Firebase Storage dependency.

## Wallet Adapter

`walletAdapter.ts` is a thin wrapper around the existing `getWallet` and `applyLedgerEntry` functions. It does not duplicate ledger or wallet logic.

## Status endpoint

`GET /api/services/status` requires authentication and reports:

```json
{
  "pi": { "enabled": false, "stub": true },
  "livekit": { "enabled": false, "stub": true },
  "notifications": { "enabled": false, "stub": true }
}
```

## Financial boundary

Gift credit, Pi asset, and withdrawable reward mutations remain backend-only. Adapter implementations must use the existing ledger service or compensating entries and must preserve immutability, transaction atomicity, and idempotency.
