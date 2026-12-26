# Chavoda Go-Live Checklist

Complete every item and attach evidence before live traffic. Do not mark an item complete without a link, URL, or command output.

## Build and tests

- [ ] Backend production build passes. Evidence: `npm run backend:build` output.
- [ ] Frontend production build passes. Evidence: `npm run frontend:build` output.
- [ ] Frontend lint passes. Evidence: `npm --prefix frontend run lint` output.
- [ ] Full backend suite passes. Evidence: latest 66+ test output.
- [ ] Staging QA checklist passes. Evidence: `docs/qa-checklist.md` completed with screenshots/log timestamps.

## Firebase and security

- [ ] Firestore rules deployed to production project. Evidence: Firebase deploy output/version.
- [ ] Firestore indexes deployed to production project. Evidence: Firebase deploy output/index status.
- [ ] Client writes are false for financial and sensitive collections. Evidence: rules review.
- [ ] Rate limit and audit log are active in production. Evidence: config and `/metrics` / audit sample.
- [ ] App Check remains off or staged. Evidence: Firebase/Cloud Run App Check setting.
- [ ] Pi and LiveKit flags remain false unless separately approved. Evidence: Cloud Run env screenshot/redacted output.

## Domain and HTTPS

- [ ] Production frontend domain is active and HTTPS valid. Evidence: browser certificate check.
- [ ] `api.<domain>` backend domain is active and HTTPS valid. Evidence: curl/health check.
- [ ] CORS contains only the production frontend origin. Evidence: Cloud Run env redacted output.
- [ ] Firebase Authorized Domains includes production frontend domain. Evidence: Firebase Console screenshot.
- [ ] No preview/staging domain is accidentally added as production CORS.

## Authentication

- [ ] Google Sign-In succeeds on production frontend domain. Evidence: test account login timestamp.
- [ ] New account creates user, wallet, and reward records. Evidence: Firestore screenshot.
- [ ] Logout redirects to `/login`.
- [ ] Protected routes cannot be accessed after logout.

## Backend health and operations

- [ ] `/health` returns `status: ok`. Evidence: URL/output.
- [ ] `/ready` returns `ready: true`. Evidence: URL/output.
- [ ] `/metrics` is accessible only to admin. Evidence: 200 admin / 403 non-admin.
- [ ] Structured logs contain request ID and no token/secret. Evidence: log sample.
- [ ] Manual backup script was tested in staging. Evidence: timestamped backup folder and document counts.
- [ ] Backup/restore dry-run documented and reviewed. Evidence: command output.

## Core manual flows

- [ ] Gift debit/credit and ledger replay work. Evidence: test account IDs/redacted balances.
- [ ] Withdrawal request/approve/reject/refund work. Evidence: status and ledger entries.
- [ ] Reward login/gift/room rules do not duplicate. Evidence: replay checks.
- [ ] Notification create/read-all work. Evidence: UI and Firestore read flags.
- [ ] Leaderboard weekly/monthly/yearly loads. Evidence: screenshots.
- [ ] Room create/join/leave works and token remains stub if LiveKit off.
- [ ] Match pairing works for two staging accounts.
- [ ] Chat thread/send/polling works.
- [ ] Event seed/list/detail and category filter work.

## Secrets and deployment

- [ ] Firebase Admin credential exists only in Secret Manager.
- [ ] LiveKit/Pi secrets are absent unless separately approved and stored in Secret Manager.
- [ ] No service-account JSON, private seed, token, or API key exists in Git/image/browser logs.
- [ ] Production env examples contain placeholders only.
- [ ] Cloud Run max instances and cost guardrails are configured.
- [ ] Vercel production environment variables are complete.

## Rollback readiness

- [ ] Previous known-good Vercel deployment is identified. Evidence: deployment URL.
- [ ] Previous known-good Cloud Run revision is identified. Evidence: revision name.
- [ ] Adapter disable procedure tested or documented.
- [ ] App Check rollback procedure documented.
- [ ] Incident contacts in `docs/runbook.md` are filled or assigned.

## Final approval

- [ ] Backend owner approval: `name/date`
- [ ] Frontend owner approval: `name/date`
- [ ] Firebase/financial owner approval: `name/date`
- [ ] Scheduled production release window: `date/time`
