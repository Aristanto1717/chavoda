# Chavoda Security and Production Hardening

## Rate limiting

Chavoda uses an in-memory fixed-window limiter:

- Global: 120 requests per minute per IP.
- Financial endpoints: 20 requests per minute per authenticated UID.
- Profile/auth endpoints: 30 requests per minute per UID or IP fallback.

Limited requests return HTTP 429 with `retryAfter` and `Retry-After` headers.

In-memory state is correct for a single backend instance only. Multi-instance production deployments must replace it with a shared store such as Redis and enforce limits at the load balancer or API gateway.

The backend exposes the `RateLimitStore` abstraction in `backend/src/middleware/rateLimit.ts` through `consume(key, limit, windowMs)`. The default `InMemoryRateLimitStore` must only be used for local development or deployments that guarantee a single backend instance. A future Redis/Upstash implementation should provide a shared atomic consume operation, while edge/API-gateway limits can provide the first layer of protection. Routes use `createRateLimiter(...)` and do not need to change when a store implementation is swapped.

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

## Withdrawal account references

Withdrawal account references are encrypted with AES-256-GCM before being written to Firestore. The request stores the ciphertext, IV, authentication tag, a masked display value, and a salted SHA-256 digest used for idempotency collision checks. User and admin list endpoints return only the masked value.

Set `WITHDRAWAL_ENCRYPTION_KEY` to a random 32-byte key encoded as 64 hexadecimal characters or Base64, and `WITHDRAWAL_HASH_SALT` to a separate random secret of at least 32 bytes. Keep both in the backend secret manager; do not commit real values. Generate values with:

```powershell
node -e "const c=require('node:crypto'); console.log(c.randomBytes(32).toString('hex'))"
```

Changing either secret affects existing records: encryption-key rotation requires decrypting and re-encrypting stored ciphertext, while changing the hash salt changes subsequent idempotency comparisons.
