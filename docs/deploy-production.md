# PiTalk Production Deployment

This document prepares a production release. The scripts are operator-run examples and are not invoked automatically.

## Prerequisites

- Go-live checklist approved
- Firebase project `pitalk-9eb51`
- Google Cloud CLI and Firebase CLI
- Vercel CLI and production project access
- Production service-account secret in Google Secret Manager
- Domain frontend and backend DNS access
- No real Pi or LiveKit enablement unless separately validated

## Production environment

Use only exact production origins in `CORS_ORIGIN`. Example:

```text
CORS_ORIGIN=https://<domain-frontend>
```

Backend secret variables:

- `GOOGLE_APPLICATION_CREDENTIALS_JSON` from Secret Manager
- `APP_CHECK_ENFORCE=false` initially
- `FEATURE_PI_ENABLED=false`
- `FEATURE_LIVEKIT_ENABLED=false`
- `FEATURE_NOTIFICATIONS_ENABLED=true`

Frontend variables:

- `NEXT_PUBLIC_FIREBASE_API_KEY`
- `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN=pitalk-9eb51.firebaseapp.com`
- `NEXT_PUBLIC_FIREBASE_PROJECT_ID=pitalk-9eb51`
- `NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID`
- `NEXT_PUBLIC_FIREBASE_APP_ID`
- `NEXT_PUBLIC_BACKEND_URL=https://api.<domain>`
- `NEXT_PUBLIC_RECAPTCHA_SITE_KEY=` unless App Check is registered and verified

## Custom frontend domain

1. Open Vercel project settings.
2. Add the production frontend domain.
3. Add the DNS records requested by Vercel.
4. Wait for HTTPS certificate provisioning.
5. Do not add wildcard origins to backend CORS.

## Backend custom domain

1. Map `api.<domain>` to the Cloud Run production service in Google Cloud Console or with Cloud Run domain mapping.
2. Create the requested DNS records.
3. Wait for managed HTTPS certificate verification.
4. Set `NEXT_PUBLIC_BACKEND_URL=https://api.<domain>` in Vercel production environment.
5. Set `CORS_ORIGIN=https://<domain-frontend>` on Cloud Run.

## Firebase Authorized Domains

1. Open Firebase Console project `pitalk-9eb51`.
2. Open Authentication > Settings > Authorized domains.
3. Add the production frontend custom domain.
4. Add the production Vercel domain if it is also used.
5. Do not add arbitrary wildcard or preview domains.
6. Test Google Sign-In on the exact production domain.

## Cloud Run production script

Example:

```powershell
.\scripts\deploy-production-backend.ps1 `
  -ProjectId pitalk-9eb51 `
  -Region asia-southeast2 `
  -Repository pitalk `
  -ProductionFrontendOrigin "https://<domain-frontend>" `
  -FirebaseAdminSecret "pitalk-firebase-admin-production" `
  -MinInstances 0 `
  -MaxInstances 10
```

The script only runs when the operator invokes it. Keep min instances 0 initially for Spark/launch cost control and increase only after load validation.

## Vercel production script

Example:

```powershell
.\scripts\deploy-production-frontend.ps1 `
  -FrontendDirectory frontend `
  -ProductionBackendUrl "https://api.<domain>" `
  -ProjectName pitalk-production
```

The script only runs when the operator invokes it. Use a Vercel production project and verify preview variables do not leak into production.

## App Check rollout

Do not enable backend enforcement until all production web clients use registered App Check and staging App Check behavior has passed.

1. Register reCAPTCHA v3 provider in Firebase Console.
2. Keep `NEXT_PUBLIC_RECAPTCHA_SITE_KEY` configured on production.
3. Keep `APP_CHECK_ENFORCE=false` while collecting and validating production telemetry.
4. In Firebase Console, enable enforcement gradually for verified resources.
5. Set `APP_CHECK_ENFORCE=true` on the backend only after web login/API calls succeed with valid App Check tokens.

If enforcement locks users out:

1. Set `APP_CHECK_ENFORCE=false` in Cloud Run and redeploy/revision traffic.
2. Disable the Firebase App Check enforcement mode that caused the issue.
3. Remove debug tokens from production browser registration.
4. Retest staging and one production canary before retrying.

## Adapter defaults

- Pi: false until staging payment/ledger validation passes.
- LiveKit: false until staging voice token/room validation passes.
- App Check: false until staged enablement.

## Production rollback

Frontend: promote the previous known-good Vercel deployment.
Backend: route 100% traffic to the previous known-good Cloud Run revision.
DNS: do not change it during rollback unless the domain itself is the incident source.
