# PiTalk

PiTalk is a social voice chat application with Google sign-in and an internal wallet foundation. Phase 1 establishes identity, profile initialization, wallet records, server-authenticated APIs, and Firestore financial access controls.

## Phase 1 Status

- **Frontend:** Next.js 16 App Router, TypeScript, Tailwind CSS, and Firebase Authentication with Google sign-in.
- **Backend:** Express + TypeScript API using Firebase Admin SDK; verifies Firebase ID tokens and owns all privileged Firestore mutations.
- **Database:** Firestore collections for `users`, `wallets`, `rewards`, and immutable `ledger` entries.
- **Identity:** Firebase UID is the primary identity. Pi identity is optional and is not used as the user key.
- **Financial boundary:** Client Firestore writes to wallets, rewards, and ledger are denied by Firestore Rules. Balance changes go through backend transactions with idempotency keys; PI amounts use fixed-precision string/BigInt arithmetic.
- **Secrets:** Firebase Admin service-account keys remain server-side and are excluded by Git ignore rules. No Firebase Storage integration is used.
- **Validation:** Backend strict TypeScript build and Vitest ledger/auth tests are available. Firestore rules have been deployed to the configured Firebase project.

Gift transactions, Pi top-ups, withdrawals, LiveKit voice, and production payout remain outside Phase 1.

## Deployment

Production deployment instructions are in [docs/deploy.md](docs/deploy.md) and [docs/deploy-production.md](docs/deploy-production.md). Go-live approval is tracked in [docs/go-live-checklist.md](docs/go-live-checklist.md). Backend deployments use `backend/Dockerfile` and Cloud Run/Secret Manager; frontend deployments use Vercel environment variables. Firestore rules and indexes deploy with `npx.cmd firebase-tools deploy --only firestore:rules,firestore:indexes --project pitalk-9eb51`.

Never commit `.env.production`, `serviceAccountKey.json`, or credentials used by Firebase Admin.

## Structure

- `frontend/` — Next.js client application
- `backend/` — Express API and Firebase Admin services
- `firebase/` — Firestore rules and indexes
- `shared/` — Shared types and schemas
- `services/` — Future Pi, LiveKit, wallet, and notification adapters
- `docs/` — Technical documentation
- `tests/` — Unit, integration, and security tests
- `scripts/` — Manual tests and maintenance scripts

## Setup

1. Create a Firebase project and enable Google Authentication.
2. Configure public Firebase web-app variables in `frontend/.env.local`.
3. Set `GOOGLE_APPLICATION_CREDENTIALS` to a local service-account JSON path for backend development. Never commit the key.
4. Install dependencies with `npm --prefix frontend install` and `npm --prefix backend install`.
5. Run the backend and frontend with `npm --prefix backend run dev` and `npm --prefix frontend run dev`.

Frontend: `http://localhost:3000`  
Backend: `http://localhost:8080`

## Staging

Staging deployment is prepared for manual testing only. No script in this repository deploys automatically until an operator invokes it.

- Staging guide: [docs/deploy-staging.md](docs/deploy-staging.md)
- Staging backend script: [scripts/deploy-staging-backend.ps1](scripts/deploy-staging-backend.ps1)
- Staging frontend script: [scripts/deploy-staging-frontend.ps1](scripts/deploy-staging-frontend.ps1)
- Keep `APP_CHECK_ENFORCE=false`, `FEATURE_PI_ENABLED=false`, and `FEATURE_LIVEKIT_ENABLED=false` during staging.
- The staging environment may share `pitalk-9eb51`; use test-only accounts and data.

## Hardening & Production Readiness

PiTalk includes request IDs, global and endpoint-specific in-memory rate limiting, standardized 500 handling, readiness checks, and audit logs for sensitive financial actions.

- Multi-instance deployments must use Redis or API-gateway rate limiting because in-memory limits are single-instance only.
- `GET /health` is liveness; `GET /ready` verifies Firestore connectivity.
- Audit data is stored in `audit_logs`; client reads and writes remain denied by Firestore rules.
- Financial mutations remain backend-only. See [docs/security.md](docs/security.md) for the security model.
- Pi and LiveKit integrations remain disabled by default. Activation details are in [docs/pi-adapter.md](docs/pi-adapter.md) and [docs/livekit-adapter.md](docs/livekit-adapter.md).
- Firebase App Check remains unforced by default. Setup and rollout guidance are in [docs/app-check.md](docs/app-check.md) and [docs/threat-model.md](docs/threat-model.md).

## Operations

- Health and readiness: [docs/monitoring.md](docs/monitoring.md)
- Manual Firestore backup/restore: [docs/backup.md](docs/backup.md)
- Spark quota and Blaze budget alerts: [docs/cost-alerts.md](docs/cost-alerts.md)
- Deployment: [docs/deploy.md](docs/deploy.md)
- Pre-deploy manual QA: [docs/qa-checklist.md](docs/qa-checklist.md)
- Production runbook: [docs/runbook.md](docs/runbook.md)

```powershell
node scripts/backup-firestore.mjs
node scripts/restore-firestore.mjs --backup=backups/YYYY-MM-DD --dry-run
.\scripts\check-usage.ps1
```
