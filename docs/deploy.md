# Chavoda Production Deployment

## Prerequisites

- Node.js 20+
- Firebase project `pitalk-9eb51`
- Firebase CLI
- Google Cloud CLI (`gcloud`) for Cloud Run
- Vercel CLI for frontend CLI deployment (optional)
- Artifact Registry repository for backend images

## Firestore rules and indexes

Deploy rules and indexes from the repository root:

```powershell
npx.cmd firebase-tools deploy --only firestore:rules,firestore:indexes --project pitalk-9eb51
```

Or:

```powershell
.\scripts\deploy-rules.ps1
```

## Backend: Google Cloud Run

Create a Secret Manager secret containing the complete Firebase service-account JSON:

```powershell
gcloud secrets create pitalk-firebase-admin --replication-policy="automatic"
gcloud secrets versions add pitalk-firebase-admin --data-file="C:\secure\service-account.json"
```

Do not put the service-account file in the repository or Docker image.

Build and push the image:

```powershell
gcloud builds submit --project pitalk-9eb51 --tag asia-southeast2-docker.pkg.dev/pitalk-9eb51/pitalk/pitalk-backend:latest backend
```

Deploy:

```powershell
gcloud run deploy pitalk-backend `
  --project pitalk-9eb51 `
  --region asia-southeast2 `
  --image asia-southeast2-docker.pkg.dev/pitalk-9eb51/pitalk/pitalk-backend:latest `
  --platform managed `
  --allow-unauthenticated `
  --port 8080 `
  --set-env-vars "CORS_ORIGIN=https://app.example.com,https://www.example.com,FEATURE_PI_ENABLED=false,FEATURE_LIVEKIT_ENABLED=false,FEATURE_NOTIFICATIONS_ENABLED=true" `
  --set-secrets "GOOGLE_APPLICATION_CREDENTIALS_JSON=pitalk-firebase-admin:latest"
```

Set the backend service URL as `NEXT_PUBLIC_BACKEND_URL` in Vercel.

The repository script can also perform build and deploy:

```powershell
.\scripts\deploy-backend.ps1 `
  -ProjectId pitalk-9eb51 `
  -Region asia-southeast2 `
  -Repository pitalk `
  -Service pitalk-backend `
  -CorsOrigin "https://app.example.com,https://www.example.com"
```

Backend alternatives:

- Railway: create a Docker service from `backend/Dockerfile`, set `PORT=8080`, configure `CORS_ORIGIN`, and mount `GOOGLE_APPLICATION_CREDENTIALS_JSON` as an environment secret.
- Fly.io: set `GOOGLE_APPLICATION_CREDENTIALS_JSON` and `CORS_ORIGIN` with `fly secrets set`, configure `internal_port = 8080`, and deploy the backend Dockerfile.

## Frontend: Vercel

Create `frontend/.env.production` locally only if needed. Configure these values in Vercel Project Settings:

- `NEXT_PUBLIC_FIREBASE_API_KEY`
- `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN`
- `NEXT_PUBLIC_FIREBASE_PROJECT_ID=pitalk-9eb51`
- `NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID`
- `NEXT_PUBLIC_FIREBASE_APP_ID`
- `NEXT_PUBLIC_BACKEND_URL=https://pitalk-backend.example.com`
- `NEXT_PUBLIC_RECAPTCHA_SITE_KEY=<optional-recaptcha-v3-site-key>`

Optional backend App Check rollout:

- `APP_CHECK_ENFORCE=false` (default)
- Set to `true` only after reCAPTCHA v3 is registered and the production web client is verified.

Optional backend adapter flags keep external providers disabled unless explicitly approved:

- `FEATURE_PI_ENABLED=false`
- `PI_API_KEY`, `PI_API_BASE_URL`, `PI_WALLET_PRIVATE_SEED`
- `FEATURE_LIVEKIT_ENABLED=false`
- `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`, `LIVEKIT_URL`

Store adapter secrets in Secret Manager. See [pi-adapter.md](pi-adapter.md) and [livekit-adapter.md](livekit-adapter.md).

Deploy through Git integration or CLI:

```powershell
npx.cmd vercel --prod --cwd frontend
```

Set the production frontend domain in Firebase Authentication authorized domains.

## Firebase Authorized Domains

In Firebase Console:

1. Open Authentication.
2. Open Settings > Authorized domains.
3. Add the Vercel production domain and custom domain.
4. Keep `localhost` only for local development.

## App Check

Firebase App Check is recommended before launch. Integrate reCAPTCHA Enterprise or a supported provider in the Next.js app and enforce provider-specific protection in Firestore/Functions where supported. App Check is not required to complete the current deployment.

## Post-deploy checklist

- `GET https://<backend-domain>/health` returns `status: ok`.
- `GET https://<backend-domain>/ready` returns `ready: true`.
- Google login works on the production domain.
- Gift send debit/credit and idempotency replay work.
- Withdrawal request, approval, reject, and refund work.
- Leaderboard returns real reward ledger totals.
- Notification badge/list and mark-read work.
- No service-account JSON or secrets appear in browser logs or Docker image.
