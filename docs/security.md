# PiTalk Security and Production Hardening

## Rate limiting

PiTalk uses an in-memory fixed-window limiter:

- Global: 120 requests per minute per IP.
- Financial endpoints: 20 requests per minute per authenticated UID.
- Profile/auth endpoints: 30 requests per minute per UID or IP fallback.

Limited requests return HTTP 429 with `retryAfter` and `Retry-After` headers.

In-memory state is correct for a single backend instance only. Multi-instance production deployments must replace it with a shared store such as Redis and enforce limits at the load balancer or API gateway.

## Request tracing and errors

Every request receives `X-Request-Id`. Clients may supply a valid ID or the backend generates a UUID. Internal errors are logged with the request ID but clients receive only a generic 500 response.

Public error responses use:

```json
{ "error": "Message", "code": "OPTIONAL_CODE", "details": "OPTIONAL" }
```

Stacks and secrets are never sent to clients.

## Audit logs

Sensitive actions are written to `audit_logs/{id}`:

- `gift_send`
- `withdrawal_request`
- `withdrawal_approve`
- `withdrawal_reject`
- `admin_ledger_credit`

Audit entries contain actor UID, action, target, request ID, safe metadata, and server timestamp. Tokens, passwords, service-account keys, and other secrets must never be added to audit metadata.

## Readiness

`GET /health` is a process liveness response. `GET /ready` performs a Firestore read and returns only `{ ready: true }` or `{ ready: false }`.

## Financial boundary

Gift credit, Pi asset, and withdrawable reward mutations remain backend-only. Firestore rules deny client writes to wallets, rewards, ledger, withdrawal requests, and audit logs.
