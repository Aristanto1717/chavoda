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
