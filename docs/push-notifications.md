# Chavoda Push Notifications

Push notifications are optional and staging-gated. They are disabled by default.

## Feature flags

Backend:

```text
FEATURE_PUSH_ENABLED=false
FEATURE_NOTIFICATIONS_ENABLED=true
```

Frontend:

```text
NEXT_PUBLIC_FEATURE_PUSH_ENABLED=false
NEXT_PUBLIC_FIREBASE_VAPID_KEY=<web-push-vapid-public-key>
```

Do not set `FEATURE_PUSH_ENABLED=true` until staging tests pass. In-app Firestore notifications continue to work even if push delivery fails.

## Required Firebase credentials

The backend uses Firebase Admin SDK credentials already used for Firestore. It does not require a separate Storage credential or client secret.

Backend requirements:

- Firebase project `pitalk-9eb51`.
- Firebase Cloud Messaging enabled in Firebase Console.
- A valid Firebase Admin service account.
- `GOOGLE_APPLICATION_CREDENTIALS_JSON` or `GOOGLE_APPLICATION_CREDENTIALS`.
- `FEATURE_PUSH_ENABLED=true` only after validation.

Frontend requirements:

- Firebase Web App configuration:
  - `NEXT_PUBLIC_FIREBASE_API_KEY`
  - `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN`
  - `NEXT_PUBLIC_FIREBASE_PROJECT_ID`
  - `NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID`
  - `NEXT_PUBLIC_FIREBASE_APP_ID`
- A public Web Push certificate (VAPID key) in `NEXT_PUBLIC_FIREBASE_VAPID_KEY`.
- HTTPS or localhost for browser notifications and service workers.
- Firebase Authorized Domain entries for the Vercel or custom frontend domain.

Generate the VAPID key in:

```text
Firebase Console
  -> Project settings
  -> Cloud Messaging
  -> Web configuration
  -> Web Push certificates
```

The VAPID public key is safe for frontend configuration. Private service-account credentials and private keys must remain server-side.

## Device token storage

The backend stores browser tokens under:

```text
device_tokens/{firebaseUid}/tokens/{token}
```

Each token document may contain:

- `token`
- `platform`
- `userAgent`
- `createdAt`
- `updatedAt`

The Firestore rules keep token reads scoped to the owning Firebase UID and deny client writes. Registration/unregistration is performed only through authenticated backend endpoints.

## Backend endpoints

All endpoints require a Firebase bearer token:

```text
POST   /api/notifications/device-token
DELETE /api/notifications/device-token
```

Register body:

```json
{
  "token": "<FCM registration token>",
  "platform": "web"
}
```

Unregister body:

```json
{
  "token": "<FCM registration token>"
}
```

The backend validates token length and stores the document using the authenticated Firebase UID.

## Delivery behavior

Every notification is written first to:

```text
notifications/{uid}/items/{notificationId}
```

Push delivery is attempted only when:

- `FEATURE_PUSH_ENABLED=true`
- notification adapter delivery is enabled
- the user has at least one registered device token
- Firebase Admin Messaging is available

FCM delivery failures or stale tokens do not remove the in-app notification.

Stale FCM tokens with `registration-token-not-registered` or `invalid-argument` results are removed server-side.

## Frontend behavior

When push is enabled and the user is authenticated:

1. The browser requests notification permission.
2. The Firebase Messaging service worker is registered.
3. The browser obtains an FCM registration token.
4. The token is sent to the backend register endpoint.
5. Foreground messages dispatch a local Chavoda notification event.

Denial or unsupported browser/API conditions produce no push setup. In-app notifications remain available.

Logout currently does not require browser token removal. If token removal is added to logout, call `/api/notifications/device-token` with `DELETE` before or after Firebase sign-out.

## Staging validation

Enable push only in a staging backend/frontend deployment:

1. Set frontend `NEXT_PUBLIC_FEATURE_PUSH_ENABLED=true`.
2. Set backend `FEATURE_PUSH_ENABLED=true`.
3. Configure the VAPID key and Firebase Admin credentials.
4. Add the staging frontend domain to Firebase Authorized domains.
5. Sign in with a test account.
6. Grant notification permission.
7. Confirm `device_tokens/{uid}/tokens/{token}` exists.
8. Trigger a gift or test notification.
9. Confirm both in-app notification and FCM delivery.
10. Revoke permission and confirm in-app fallback remains.
11. Remove stale/invalid token and confirm repeat delivery does not fail.

Do not enable production push until staging delivery, unsubscribe behavior, and stale-token cleanup pass.

## Security

- Never commit service-account JSON or private keys.
- Never expose private FCM credentials in `NEXT_PUBLIC_*`.
- Never write device tokens directly from the client.
- Never log FCM tokens or notification payload credentials.
- Keep Firestore rules denying client writes to `device_tokens`.
- Use backend Firebase Admin SDK for FCM delivery.
