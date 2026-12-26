# Chavoda Production Deployment

This guide deploys the Next.js frontend behind Firebase Hosting and Cloud Run, with the Express API remaining on Render. It does not deploy Firebase Storage or change Firestore rules, indexes, or financial boundaries. The instructions are manual; no production deployment is run as part of this change.

## Architecture and trade-offs

The app cannot currently use Next.js static export: routes such as `/chat/[threadId]`, `/events/[eventId]`, and `/rooms/[roomId]` use runtime IDs and do not provide `generateStaticParams`. Exporting static files would not support arbitrary direct links to those pages.

Firebase Hosting is configured as the public frontend origin. It serves files from `frontend/public` and rewrites application requests to the `pitalk-frontend` Cloud Run service, which runs the Next.js standalone server. This preserves App Router and dynamic route behavior, but requires a Google Cloud billing-enabled project and incurs Cloud Run/Cloud Build costs. Cloud Run serves Next.js-generated static chunks with Next's cache headers; Firebase Hosting also has cache header rules for public static files. The Express backend remains on Render.

The root `firebase.json` deploys only Hosting when using the command below. Firestore rules and indexes are not deployed by that command.

## Prerequisites

- Firebase project `pitalk-9eb51`, Google Authentication, Firestore, and Firebase Hosting enabled
- A Render backend URL, for example `https://<render-service>.onrender.com`
- Google Cloud billing enabled, plus Cloud Run, Cloud Build, and Artifact Registry APIs enabled
- `gcloud`, Docker, and Node.js/npm installed
- Permission to deploy Cloud Run and Firebase Hosting in `pitalk-9eb51`

## Prepare frontend environment

1. Copy `frontend/.env.production.example` to `frontend/.env.production`.
2. Replace the Firebase web config placeholders with the values from Firebase Console > Project settings > Your apps.
3. Set `NEXT_PUBLIC_BACKEND_URL` to the actual Render service URL.
4. Set `NEXT_PUBLIC_RECAPTCHA_SITE_KEY` only if a production reCAPTCHA v3 site key is configured; otherwise leave it empty.
5. Do not place Firebase Admin credentials, Pi credentials, LiveKit secrets, or any other server secret in `NEXT_PUBLIC_*`.
6. Keep the real `.env.production` local and out of version control. Check for conflicting `frontend/.env.local` values before running a local production build; Next.js loads local env files during builds.

The `NEXT_PUBLIC_*` values are embedded into the browser bundle at build time. Changing them requires rebuilding and redeploying the frontend image.

Validate the frontend build:

```powershell
npm --prefix frontend run build
```

The build produces `.next/standalone`; it does not produce `frontend/out`.

## Build and deploy the Next.js Cloud Run service

The service must exist before Firebase Hosting can rewrite requests to it. Run these commands from the repository root, after preparing the production environment:

```powershell
$project = "pitalk-9eb51"
$region = "asia-southeast1"
$repository = "pitalk"
$image = "$region-docker.pkg.dev/$project/$repository/pitalk-frontend:production"

gcloud config set project $project
gcloud services enable run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com --project $project
gcloud artifacts repositories create $repository --repository-format docker --location $region --project $project
gcloud auth configure-docker "$region-docker.pkg.dev"
```

If the Artifact Registry repository already exists, skip its `create` command. Load the production environment file into the current PowerShell process and build the image:

```powershell
Get-Content frontend\.env.production | ForEach-Object {
  if ($_ -match '^\s*([^#=]+)=(.*)$') {
    Set-Item -Path "Env:$($matches[1].Trim())" -Value $matches[2].Trim()
  }
}

docker build --platform linux/amd64 -f frontend/Dockerfile -t $image `
  --build-arg "NEXT_PUBLIC_FIREBASE_API_KEY=$env:NEXT_PUBLIC_FIREBASE_API_KEY" `
  --build-arg "NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN=$env:NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN" `
  --build-arg "NEXT_PUBLIC_FIREBASE_PROJECT_ID=$env:NEXT_PUBLIC_FIREBASE_PROJECT_ID" `
  --build-arg "NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID=$env:NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID" `
  --build-arg "NEXT_PUBLIC_FIREBASE_APP_ID=$env:NEXT_PUBLIC_FIREBASE_APP_ID" `
  --build-arg "NEXT_PUBLIC_BACKEND_URL=$env:NEXT_PUBLIC_BACKEND_URL" `
  --build-arg "NEXT_PUBLIC_RECAPTCHA_SITE_KEY=$env:NEXT_PUBLIC_RECAPTCHA_SITE_KEY" `
  frontend

docker push $image
gcloud run deploy pitalk-frontend --image $image --region $region --project $project `
  --platform managed --allow-unauthenticated --port 8080 --memory 1Gi
```

Cloud Run's `PORT` environment variable is used by the standalone Next.js server. Do not add Firebase Admin credentials to this frontend service.

## Firebase Hosting deployment

The Hosting rewrite in root `firebase.json` targets Cloud Run service `pitalk-frontend` in `asia-southeast1`. After deploying that service and checking that it responds, deploy Hosting from the repository root:

```powershell
npx.cmd firebase-tools deploy --only hosting --project pitalk-9eb51
```

Expected public URLs:

- `https://pitalk-9eb51.web.app`
- `https://pitalk-9eb51.firebaseapp.com`

This Hosting-only deploy does not publish or alter Firestore rules/indexes.

## Firebase Authentication and Render CORS

Before testing login:

1. In Firebase Console, open Authentication > Settings > Authorized domains.
2. Add `pitalk-9eb51.web.app` and `pitalk-9eb51.firebaseapp.com`.
3. In the Render backend service's Environment settings, set `CORS_ORIGIN` to both exact origins, comma-separated:

   ```text
   https://pitalk-9eb51.web.app,https://pitalk-9eb51.firebaseapp.com
   ```

4. Save/redeploy the Render service after changing CORS.
5. Keep `FEATURE_PI_ENABLED=false` and `FEATURE_LIVEKIT_ENABLED=false` until their separate staging validation and release approval.

## Rollback

- In Firebase Console > Hosting > Release history, roll back to the last known-good Hosting release if Hosting configuration or public assets need reverting.
- For an application-code rollback, route Cloud Run traffic back to the previous known-good `pitalk-frontend` revision in Cloud Run > Revisions. If needed, rebuild the prior Git revision into an image and deploy that image.
- Roll back the Render backend separately using its dashboard. Verify API health and CORS after rollback.

## Production verification checklist

- Open both Hosting domains over HTTPS.
- Sign in with Google on each domain.
- Verify dashboard profile and wallet load.
- Verify gift catalog and gift flow only with approved test accounts/data.
- Verify random match behavior; voice remains unavailable while LiveKit is disabled.
- Verify chat list, direct thread, sending, and older message pagination.
- Verify event list, event detail, join/cancel, and participant count.
- Confirm browser requests reach the Render backend and Render logs show no CORS failures.
- Verify wallet/ledger permissions and balances remain backend-authoritative; do not make client-side financial writes.
- Confirm Firebase Storage is not required.
