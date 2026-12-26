# Firebase App Check

App Check is optional and disabled by enforcement until every supported client is ready.

## reCAPTCHA v3 site key

1. Open Google reCAPTCHA Admin Console.
2. Register a reCAPTCHA v3 site for the Chavoda production domain.
3. Add `localhost` only for development testing.
4. Copy the public site key into `NEXT_PUBLIC_RECAPTCHA_SITE_KEY`.

The site key is public. The reCAPTCHA secret must remain server-side and is not used by this frontend setup.

## Firebase Console registration

1. Open Firebase Console for `pitalk-9eb51`.
2. Open App Check.
3. Register the web app with reCAPTCHA v3 and the site key.
4. Keep enforcement disabled initially.
5. Enable enforcement only after web production traffic and any backend App Check clients are verified.

## Localhost debug token

Next.js sets `window.FIREBASE_APPCHECK_DEBUG_TOKEN = true` when `NODE_ENV !== "production"`. Firebase will print or expose a debug token through browser tooling. Register that token in Firebase Console for local debugging.

Do not register development debug tokens in production project settings or expose them in source control.

## Backend enforcement

Set:

```text
APP_CHECK_ENFORCE=false
```

by default. Set `APP_CHECK_ENFORCE=true` only after App Check is registered and verified. The backend reads `X-Firebase-AppCheck` and returns safe 401 responses for missing or invalid tokens.

Do not enable enforcement before web login, API calls, and any mobile/alternative client have working App Check attestation.

Production rollback: disable backend `APP_CHECK_ENFORCE=true` enforcement and set it back to `false`, then disable or revise the Firebase Console enforcement mode. Verify Google login and API calls on one production canary before retrying staged enforcement.
