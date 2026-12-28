# Chavoda Multi-Platform Backend

## Target architecture

- **Web:** Next.js on Vercel, using Firebase Authentication and the Chavoda REST API.
- **Android and iOS:** React Native with Expo, using Firebase Authentication and the same REST API. Native LiveKit support is planned.
- **Backend:** Express + TypeScript on Railway. The backend verifies Firebase ID tokens and uses Firebase Admin for trusted Firestore access and server-side operations.
- **Firebase:** project `pitalk-9eb51` for Authentication, Firestore, App Check, and planned FCM delivery.
- **LiveKit:** server-minted access tokens; native room UI/integration is planned.

```text
Next.js web ─────┐
Expo Android ────┼── HTTPS REST + Firebase ID Token ──> Express API ──> Firebase Admin / Firestore
Expo iOS ────────┘                                           └───────> LiveKit token service
```

All clients use the same API and Firebase UID identity. Pi usernames are not authentication identifiers. Financial balances and ledgers remain server-authoritative; mobile clients must not write financial records directly.

## Platform-agnostic REST and authentication

The Express routes use JSON request/response bodies and standard HTTP headers. The backend route audit found no browser-only API dependency (such as `window`, `localStorage`, cookies, or service workers). CORS middleware is configured for browser origins; it does not prevent native Android/iOS HTTP clients from calling the API.

Every protected endpoint uses a Firebase ID token in the standard header:

```http
Authorization: Bearer <Firebase-ID-token>
```

Each platform obtains the ID token from its Firebase Auth SDK and sends it to the API. The Express auth middleware passes the token to Firebase Admin `verifyIdToken()` and uses the returned Firebase `uid`; it does not depend on the sign-in platform or Pi username. Admin endpoints additionally check the backend user's admin role.

Web browsers must be allowed by the backend `CORS_ORIGIN` (or legacy `ALLOWED_ORIGINS`) setting. CORS is a browser policy; native clients do not need their app origins added to that allowlist.

`POST /api/auth/google` is a Google-specific profile initialization endpoint, not a browser-only endpoint. Clients using another Firebase sign-in provider should use the provider-neutral `POST /api/auth/profile`.

## Main endpoints for mobile

Use the Railway API base URL over HTTPS. Unless stated otherwise, endpoints below require the Firebase bearer token.

| Use | Endpoints |
|---|---|
| Health/readiness | `GET /health`, `GET /ready` (public) |
| Initialize profile / daily login | `POST /api/auth/profile` |
| Current profile | `GET /api/user/me`, `PATCH /api/user/me` |
| Discover/search | `GET /api/users/discover`, `GET /api/users/search` |
| Services | `GET /api/services/status` |
| Wallet read | `GET /api/wallet/me`, `GET /api/wallet/ledger` |
| Gift | `GET /api/gift/catalog`, `POST /api/gift/send` |
| Reward and withdrawal | `GET /api/reward/rules`, `POST /api/reward/withdraw`, `GET /api/reward/withdrawals/me` |
| Notifications | `GET /api/notifications`, `GET /api/notifications/unread-count`, `POST /api/notifications/:id/read`, `POST /api/notifications/read-all` |
| Device token | `POST /api/notifications/device-token`, `DELETE /api/notifications/device-token` |
| Leaderboard | `GET /api/leaderboard`, `GET /api/leaderboard/me` |
| Chat | `GET/POST /api/chat/threads`, `GET/POST /api/chat/threads/:id/messages` |
| Friends | `GET/POST /api/friends`, `POST /api/friends/requests/:id/accept`, `POST /api/friends/requests/:id/reject`, `DELETE /api/friends/:uid` |
| Events | `GET /api/events`, `GET /api/events/:id`, `POST /api/events/:id/join`, `POST /api/events/:id/leave`, `GET /api/events/:id/participants` |
| Voice rooms | `GET /api/voice/categories`, `GET/POST /api/voice/rooms`, `GET /api/voice/rooms/:id`, `POST /api/voice/rooms/:id/join`, `POST /api/voice/rooms/:id/leave`, `POST /api/voice/rooms/:id/heartbeat`, `GET /api/voice/rooms/:id/token` |
| Random match | `POST /api/match/join`, `GET /api/match/status`, `POST /api/match/leave` |

Financial actions such as gift sending and withdrawals retain their existing backend authorization, App Check, rate-limit, transaction, and idempotency requirements. Do not call ledger mutation endpoints from a client, write financial Firestore documents directly, or alter financial rules as part of mobile enablement.

## App Check

App Check is separate from Firebase Auth. The existing backend middleware accepts the Firebase App Check token in `X-Firebase-AppCheck` when `APP_CHECK_ENFORCE=true`; enforcement should remain off until every supported client is registered and verified.

- Web: Firebase App Check with reCAPTCHA.
- Android: Firebase App Check with Play Integrity (planned).
- iOS: Firebase App Check with DeviceCheck (planned).

Protected financial routes require the App Check header when enforcement is enabled. Do not enable enforcement until web and native attestation have been tested.

## FCM device tokens

The authenticated registration endpoints are already available. Register a native token with its platform:

```http
POST /api/notifications/device-token
Authorization: Bearer <Firebase-ID-token>
Content-Type: application/json

{"token":"<FCM-registration-token>","platform":"android"}
```

Use `"ios"` or `"web"` for the corresponding client. The platform field currently defaults to `"web"` when omitted, so native clients should always send it. Registration is stored under `device_tokens/{firebaseUid}/tokens/{token}` with platform and timestamps. Unregister with:

```http
DELETE /api/notifications/device-token
Authorization: Bearer <Firebase-ID-token>
Content-Type: application/json

{"token":"<FCM-registration-token>"}
```

FCM delivery for Android/iOS is a future client integration. Push feature flags remain staging-gated and disabled by default; in-app notifications continue to work independently.

## LiveKit, push, and deep linking roadmap

- **LiveKit:** mobile clients will request a room token from `GET /api/voice/rooms/:id/token` and connect with the native LiveKit SDK. Tokens are minted by the backend; LiveKit secrets must never be included in an app bundle.
- **FCM push:** native clients will obtain FCM registration tokens and use the device-token endpoints above. Push delivery must be validated in staging before enabling its feature flag.
- **Deep linking:** notification payloads can later route users into chat, events, or rooms. Define and validate supported link targets before wiring push actions.

No Expo/React Native dependencies or native application code are added by this backend preparation.
