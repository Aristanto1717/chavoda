# Deploy Chavoda Backend to Render

This guide deploys the backend only. It does not configure Firebase Storage. Render free web services can sleep after inactivity and cold-start on the next request; confirm current plan terms and account eligibility in Render before relying on free resources. Free-tier signup and billing requirements may vary, so do not assume card-free availability for every account.

## Prerequisites

- A GitHub repository connected to Render
- A Render account and permission to create a Web Service
- Firebase project `pitalk-9eb51`, Google Authentication, and Firestore enabled
- A Firebase Admin service-account JSON stored securely outside the repository
- Frontend preview origin from Vercel, for example `https://pitalk-staging.vercel.app`

## Create the Render service

1. In Render Dashboard choose **New > Web Service**.
2. Connect the Chavoda GitHub repository.
3. Choose the repository branch intended for staging.
4. Configure the service:

| Setting | Value |
| --- | --- |
| Root Directory | `backend` |
| Runtime | Node |
| Build Command | `npm install && npm run build` |
| Start Command | `npm start` |
| Instance Type | Free (if available for the account) |
| Region | Singapore or the closest available region |

The backend reads `process.env.PORT` and binds to `0.0.0.0`. Render provides the port at runtime.

## Environment variables

Add these in Render **Environment** settings:

| Key | Value |
| --- | --- |
| `GOOGLE_APPLICATION_CREDENTIALS_JSON` | Full Firebase service-account JSON as one-line JSON; use Render secret environment value |
| `CORS_ORIGIN` | `http://localhost:3000` temporarily, then replace with the exact Vercel preview origin |
| `APP_CHECK_ENFORCE` | `false` |
| `FEATURE_PI_ENABLED` | `false` |
| `FEATURE_LIVEKIT_ENABLED` | `false` |
| `FEATURE_NOTIFICATIONS_ENABLED` | `true` |
| `PORT` | Leave managed by Render; backend fallback is 8080 |

Never commit or paste service-account JSON into source files, logs, or Docker images. Use Render's secret environment controls. No Firebase Storage configuration is needed.

Set the value to the raw service-account JSON object, for example the complete contents beginning with `{` and ending with `}`. Do not wrap it in shell quotes, and do not paste an abbreviated or redacted JSON value. A JSON string containing escaped newlines is supported by the backend, but the `project_id`, `client_email`, and `private_key` fields must remain present and valid. After correcting the secret, redeploy/restart the service and verify `/health` and `/ready`.

Render free services may sleep after about 15 minutes without traffic, causing a cold start that can take around a minute. Free-instance hours are commonly limited to roughly 750 hours per workspace/month; verify current plan limits in Render's dashboard because quotas and availability change.

## Connect Vercel preview

1. Deploy the frontend as a Vercel Preview deployment.
2. Set `NEXT_PUBLIC_BACKEND_URL` in the Vercel Preview environment to `https://<service-name>.onrender.com`.
3. Update Render `CORS_ORIGIN` to the exact Vercel preview origin, without a trailing slash. Multiple origins may be comma-separated.
4. Redeploy/restart the Render service after changing environment variables.
5. Add the Vercel preview domain to Firebase Authentication > Settings > Authorized domains.

The frontend example file `frontend/.env.staging.example` contains a placeholder Render URL; replace it in Vercel Preview settings, not in committed source.

## Verify deployment

After Render reports the service as live:

```powershell
Invoke-RestMethod https://<service-name>.onrender.com/health
Invoke-RestMethod https://<service-name>.onrender.com/ready
```

Expected responses:

```json
{"status":"ok","service":"chavoda"}
{"ready":true}
```

Then use the Vercel preview URL to sign in with Google and verify the dashboard wallet loads. Check Render service logs for startup errors; never copy secrets into support messages.

## Rollback

In Render Dashboard open the service's **Events/Deploys** list, select the last known-good deploy, and use **Rollback**. After rollback, verify `/health`, `/ready`, and Google login from Vercel preview.
