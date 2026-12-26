# Chavoda Staging Deployment

This guide prepares a staging deployment only. It does not deploy or enable production App Check, Pi, or LiveKit.

## Prerequisites

- Node.js 20+
- Google Cloud CLI with access to Firebase project `pitalk-9eb51`
- Vercel CLI
- Firebase CLI
- Docker-compatible Cloud Build through `gcloud builds submit`
- Staging Vercel domain, for example `https://pitalk-staging.vercel.app`

## Data isolation warning

Staging may use the same Firebase project `pitalk-9eb51` for faster setup. Test accounts and financial values will affect the shared data. For real isolation, use a separate Firebase staging project and update all `NEXT_PUBLIC_FIREBASE_*` and Firebase Admin credentials.

## Backend: Cloud Run staging

Store the staging Firebase service-account JSON in Secret Manager:

```powershell
gcloud secrets create pitalk-firebase-admin-staging --replication-policy="automatic"
gcloud secrets versions add pitalk-firebase-admin-staging --data-file="C:\secure\pitalk-staging-service-account.json"
```

Deploy from repository root:

```powershell
.\scripts\deploy-staging-backend.ps1 `
  -ProjectId pitalk-9eb51 `
  -Region asia-southeast2 `
  -Repository pitalk `
  -StagingCorsOrigin "https://pitalk-staging.vercel.app"
```

The script builds `backend/Dockerfile`, deploys `pitalk-backend-staging`, and prints `STAGING_BACKEND_URL`. Required staging values:

- `PORT=8080`
- `CORS_ORIGIN=https://pitalk-staging.vercel.app` plus preview domains as needed
- `APP_CHECK_ENFORCE=false`
- `FEATURE_PI_ENABLED=true` only on Pi staging service
- `PI_API_KEY`, `PI_API_BASE_URL`, and `PI_WALLET_PRIVATE_SEED` from staging Secret Manager
- `FEATURE_LIVEKIT_ENABLED=true` only for LiveKit staging
- `FEATURE_NOTIFICATIONS_ENABLED=true`
- `FEATURE_LIVEKIT_ENABLED=true` only on staging
- `LIVEKIT_API_KEY` and `LIVEKIT_API_SECRET` from staging Secret Manager
- `LIVEKIT_URL` set to the staging LiveKit WebSocket URL
- `GOOGLE_APPLICATION_CREDENTIALS_JSON` mapped from Secret Manager

Do not put the service-account JSON, LiveKit API secret, Pi API key, or Pi wallet seed in the image or Git. Store LiveKit and Pi credentials in staging Secret Manager. Set `FEATURE_LIVEKIT_ENABLED=true` and `FEATURE_PI_ENABLED=true` only on the staging backend service; keep both false in production.

## Frontend: Vercel staging

Create `.env.staging.local` only from `frontend/.env.staging.example` if local preview variables are needed. Vercel environment variables should include:

- `NEXT_PUBLIC_FIREBASE_API_KEY`
- `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN=pitalk-9eb51.firebaseapp.com`
- `NEXT_PUBLIC_FIREBASE_PROJECT_ID=pitalk-9eb51`
- `NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID`
- `NEXT_PUBLIC_FIREBASE_APP_ID`
- `NEXT_PUBLIC_BACKEND_URL=<staging Cloud Run URL>`
- `NEXT_PUBLIC_RECAPTCHA_SITE_KEY=` while App Check enforcement is off

Preview deploy:

```powershell
.\scripts\deploy-staging-frontend.ps1 `
  -FrontendDirectory frontend `
  -BackendStagingUrl "https://pitalk-backend-staging-<region>-run.app" `
  -ProjectName pitalk-staging
```

Alternative: connect the repository to Vercel, select Preview deployments, and configure the same environment variables in the Vercel Preview environment.

## Firebase Authorized Domains

1. Open Firebase Console for `pitalk-9eb51`.
2. Open Authentication > Settings > Authorized domains.
3. Add the Vercel staging domain and any stable preview domain used for staging.
4. Keep production domains separate and do not remove existing authorized domains.

Vercel generated preview URLs may change. For stable testing, use a custom staging domain or stable Vercel project domain.

## CORS and security

Set backend `CORS_ORIGIN` to a comma-separated list of exact staging origins. Do not use `*` with Firebase credentials. Keep rate limiting and audit logging enabled.

App Check remains `false`. Pi and LiveKit feature flags remain `false`. No frontend or backend adapter should call real payment/voice APIs until separate approval.

## Alternative backend platforms

### Railway

- Import the repository or configure Docker root `backend`.
- Set `PORT=8080` and all staging env variables.
- Store Firebase credential JSON in Railway variables/secrets.
- Set CORS to the Vercel staging origin.

### Fly.io

- Build `backend/Dockerfile`.
- Set `internal_port = 8080`.
- Use `fly secrets set GOOGLE_APPLICATION_CREDENTIALS_JSON='...' APP_CHECK_ENFORCE=false FEATURE_PI_ENABLED=false FEATURE_LIVEKIT_ENABLED=false CORS_ORIGIN='https://...'`.

## Validation

Run the manual checklist in `docs/qa-checklist.md` against the staging frontend and backend URLs. Verify `/health`, `/ready`, login, gift, withdrawal, leaderboard, notifications, chat, events, room, and match flow.

## Rollback

### Cloud Run

List revisions and route traffic back to the previous revision:

```powershell
gcloud run revisions list --project pitalk-9eb51 --region asia-southeast2 --service pitalk-backend-staging
gcloud run services update-traffic pitalk-backend-staging --project pitalk-9eb51 --region asia-southeast2 --to-revisions <previous-revision>=100
```

### Vercel

Use the Vercel dashboard Deployments view and Promote/rollback the previous successful preview or deployment. Do not remove production Firebase Authorized domains during rollback.
