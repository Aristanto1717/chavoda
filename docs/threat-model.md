# Chavoda Threat Model

## Sensitive assets

- Wallet balances: gift credit, Pi asset, and withdrawable reward
- Immutable ledger entries and idempotency keys
- Withdrawal and Pi payment records
- Firebase service-account credentials and private seeds
- Firebase ID tokens and App Check tokens
- Audit logs and notification content

## Main threats

1. Direct client mutation of balances or ledger records.
2. Replay or duplicate gift, withdrawal, Pi, or reward operations.
3. ID token leak or misuse by unauthorized callers.
4. App Check bypass or replay abuse.
5. Excessive API traffic causing cost or denial of service.
6. Privilege escalation through missing role checks.
7. Secret leakage in logs, images, source control, or frontend bundles.

## Existing mitigations

- Firestore rules deny client writes to financial and audit collections.
- Financial operations use Firebase Admin SDK, transactions, and idempotency keys.
- Gift, withdrawal, reward, Pi, and ledger operations validate amounts and ownership server-side.
- Global and endpoint-specific rate limits reduce abuse.
- Audit logs record sensitive backend actions without token or secret fields.
- App Check is implemented as optional enforcement with a default no-op behavior.
- Firebase credentials and adapter secrets are read from environment variables and Secret Manager.
- Docker and Git ignore secret/config artifacts.
- Structured request logs omit bearer tokens and secret values.

## Residual risk

- In-memory rate limits apply per backend instance only; Redis/API-gateway limits are needed for multi-instance deployments.
- In-memory metrics are instance-local and require aggregation for autoscaling.
- App Check is not a substitute for Firebase Authentication or server authorization.
- Service-account credentials remain powerful if leaked and require rotation and restricted IAM roles.
- Spark quota exhaustion can interrupt writes; Blaze budget controls and monitoring should be enabled.
- Manual JSON backups are not Point-in-Time Recovery.

## Follow-up actions

- Enable App Check enforcement only after production and debug testing.
- Add provider abuse monitoring and alert thresholds.
- Replace in-memory rate limits with a shared Redis store for multiple instances.
- Restrict service-account IAM and rotate secrets periodically.
- Add managed backup/PITR on Blaze when budget permits.
