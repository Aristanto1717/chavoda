# Pi Adapter Activation

The Pi adapter is disabled by default. `FEATURE_PI_ENABLED=false` keeps Pi methods disabled and the `/api/pi/status` endpoint reports `stub: true`. Set `FEATURE_PI_ENABLED=true` only on staging after sandbox credentials are available. Production remains false until staging validation is complete.

## Environment variables

- `FEATURE_PI_ENABLED=true`
- `PI_API_KEY`: server-side Pi API credential
- `PI_API_BASE_URL`: approved Pi API base URL, for example the endpoint assigned for the integration
- `PI_WALLET_PRIVATE_SEED`: staging sandbox private seed only for a future custody-aware implementation; never log or expose it

Never set the private seed or API key in `NEXT_PUBLIC_*` variables or frontend code.

## Activation

1. Obtain approved Pi production API access and verify the official API contract.
2. Store `PI_API_KEY` and `PI_WALLET_PRIVATE_SEED` in Cloud Run Secret Manager or another secret manager.
3. Set `PI_API_BASE_URL` to the approved HTTPS endpoint.
4. Set `FEATURE_PI_ENABLED=true` and deploy the backend.
5. Verify `/api/pi/status`, create a sandbox/test payment, and verify it before enabling mainnet behavior.

## API behavior

- `GET /api/pi/status` reports adapter state.
- `POST /api/pi/payment` creates a payment request.
- `POST /api/pi/verify` verifies a payment and credits `piAsset` only through `applyLedgerEntry` using `pi:{paymentId}` idempotency.

A successful Pi verification is the only server-side trigger for Pi asset credit. The frontend cannot write `piAsset` directly.

## Security and limits

Pi calls use a 10-second timeout and return safe errors without secret or response leakage. Use sandbox/testnet access only in staging and do not enable mainnet until official production access is approved. API credentials, private seeds, and payment secrets must never appear in logs, audit metadata, browser code, or Docker files.

After staging validation: leave production `FEATURE_PI_ENABLED=false`, then enable through a reviewed deployment change only after payment verification and ledger replay tests pass in staging.

## Staging sandbox test

1. Use only approved sandbox/testnet credentials. Set `FEATURE_PI_ENABLED=true` on the staging backend.
2. Leave `FEATURE_PI_ENABLED=false` on all production backends.
3. Store `PI_API_KEY`, `PI_API_BASE_URL`, and, if required by the approved integration, `PI_WALLET_PRIVATE_SEED` in server-side staging secrets.
4. Open `/wallet` with a staging account and confirm the Pi status is `Aktif`.
5. Submit an amount with at most 6 decimal places and a memo.
6. Confirm the backend returns `paymentId`, status, and optional `paymentUrl`, `qrCodeUrl`, `deepLink`, or `instruction`.
7. Complete or mock the sandbox payment.
8. Confirm `/api/pi/verify` polls successfully, `piAsset` increases once, and `ledger/pi:{paymentId}` is replay-safe.
9. Confirm audit logs contain `pi_payment_create`, `pi_payment_verify`, and one `pi_ledger_credit` for the first successful verification.
10. Disable the feature flag to confirm `/api/pi/status` reports `stub: true` and create/verify return 503.

The mock test suite can verify the frontend-independent backend contract without network access:

```powershell
npx vitest run tests/backend/pi.test.ts
```
