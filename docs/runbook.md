# Chavoda Production Runbook

## References

- Deployment: `docs/deploy.md`
- Staging: `docs/deploy-staging.md`
- Monitoring: `docs/monitoring.md`
- Backup: `docs/backup.md`
- Cost: `docs/cost-alerts.md`
- Security: `docs/security.md`
- QA: `docs/qa-checklist.md`

## Restart backend

Cloud Run:

```powershell
Redeploy the current source or image to create a new revision:

```powershell
gcloud run deploy pitalk-backend --project pitalk-9eb51 --region asia-southeast2 --image <known-good-image>
```

Do not route traffic to an unverified revision. Cloud Run can split or rollback traffic after health/readiness checks pass.
```

Use normal revision redeployment instead of deleting a service. Railway: restart the backend service and verify `/health` and `/ready`.

## Health and readiness

```text
GET /health
GET /ready
```

Expected:

- `/health`: `{ status: 'ok', service: 'chavoda' }`
- `/ready`: `{ ready: true }`

If `/ready` is false, verify Cloud Run environment, Google credentials, network egress, and Firestore availability.

## Rollback frontend

Roll back Firebase Hosting using its Release history and route Cloud Run to the previous known-good frontend revision. Confirm Firebase Authorized Domains and `NEXT_PUBLIC_BACKEND_URL` remain unchanged.

## Rollback backend

List revisions:

```powershell
gcloud run revisions list --project pitalk-9eb51 --region asia-southeast2 --service pitalk-backend
```

Route traffic to the last known-good revision:

```powershell
gcloud run services update-traffic pitalk-backend --project pitalk-9eb51 --region asia-southeast2 --to-revisions <revision-name>=100
```

## Disable adapters

For Pi:

```text
FEATURE_PI_ENABLED=false
```

Redeploy/restart backend. `/api/pi/payment` and `/api/pi/verify` return 503 and Pi UI stays Segera hadir.

For LiveKit:

```text
FEATURE_LIVEKIT_ENABLED=false
```

LiveKit token endpoint returns stub true. Room and match queue may remain usable as metadata-only features.

For App Check:

```text
APP_CHECK_ENFORCE=false
```

Disable only during a verified rollout incident after access is coordinated.

## 5xx spike

1. Check Cloud Run logs for `requestId` and status JSON.
2. Confirm `/ready`.
3. Check Firestore availability and credentials.
4. Check recent backend revision and rollback if regression appears.
5. Preserve request IDs for escalation; never copy token or secret values.

If a new backend revision was deployed, use the previous known-good revision after `/health` and `/ready` validation.
## 429 spike

1. Check `/metrics` `rateLimited429`.
2. Identify IP/UID pattern from structured logs if available.
3. If a legitimate client is blocked, verify proxy/IP headers and reduce burst traffic.
4. If abuse is present, keep limits tight and enable App Check after staged validation.

## Balance mismatch

1. Freeze new financial mutations if required.
2. Compare wallet and ledger records for the affected UID.
3. Check idempotency key and paired debit/credit entries.
4. Do not edit ledger records or wallet balances directly.
5. Apply a compensating transaction only through backend Admin SDK and a documented idempotency key.

## Double ledger concern

1. Search `ledger/{idempotencyKey}` and paired gift IDs.
2. Confirm whether the transaction marker exists.
3. Verify wallet and ledger entry counts.
4. Do not add a second compensating entry unless the first mutation is confirmed double-applied.
5. Preserve audit logs and request IDs.

## Escalation contacts

- Backend/on-call: `<contact-placeholder>`
- Firebase owner: `<contact-placeholder>`
- Vercel owner: `<contact-placeholder>`
- Financial operations: `<contact-placeholder>`

## Daily operations

- Check `/health` and `/ready`.
- Review `/metrics` 5xx and 429 counters.
- Check Firebase Usage and billing alerts.
- Run the manual Firestore backup once per day.
- Verify latest backup files exist under `backups/YYYY-MM-DD-HHMMSS-*`.
