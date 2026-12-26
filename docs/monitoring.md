# Chavoda Monitoring

## Health and readiness

- `GET /health` is liveness: process status only.
- `GET /ready` performs a Firestore read and returns `{ ready: true }` or `{ ready: false }`.

Do not expose internal Firestore errors through `/ready`.

## Metrics

`GET /metrics` requires an authenticated Firebase admin user.

Response fields:

- `uptime`: process uptime in seconds
- `requestTotal`: in-memory request count
- `errors5xx`: in-memory 5xx count
- `rateLimited429`: in-memory 429 count
- `ledgerToday`: ledger documents created since UTC midnight
- `giftToday`: gift transaction documents since UTC midnight
- `withdrawalPending`: current pending withdrawal requests
- `activeUsersApprox`: approximate users active in the prior 24 hours
- `matchWaiting`: users currently waiting in match queue
- `chatMessagesToday`: chat messages created since UTC midnight

Metrics are instance-local. In a multi-instance deployment, aggregate metrics from each instance or move counters to a shared metrics system.

## Structured logs

Every request logs JSON containing:

- `requestId`
- `method`
- `path`
- `status`
- `durationMs`
- `uid` when authenticated

Tokens, bearer headers, service-account keys, and secret values are not logged.

## Cloud Run logging

For Cloud Run, view logs in Google Cloud Console > Logging > Logs Explorer. Use filters such as:

```text
resource.type="cloud_run_revision"
textPayload:"{\"requestId\""
```

For request IDs returned in `X-Request-Id`, search the same ID in Logs Explorer.
