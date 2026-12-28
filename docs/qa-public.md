# Chavoda Public End-to-End QA Checklist

## Public targets

- Frontend: https://pitalk-eight.vercel.app
- Backend: https://pitalk-production.up.railway.app
- Firebase project: `pitalk-9eb51`
- Test accounts: use two normal accounts and one admin account.
- Production financial boundary: do not change the wallet, ledger, reward, or withdrawal rules. Use test balances and idempotency keys.

## Shared DevTools procedure

For every feature:

1. Open Chrome DevTools with **Network** and **Console**.
2. Filter Network by `pitalk-production.up.railway.app`.
3. Confirm frontend requests carry a Firebase ID token in `Authorization: Bearer ...`.
4. Confirm responses use HTTP 200/2xx for successful actions and documented 400/403/404/409/500 responses for invalid actions.
5. Record the request ID or response body for failures.
6. Check Console for CORS, `401`, `403`, `500`, uncaught TypeScript/runtime errors, and missing environment variables.
7. Do not paste Firebase ID tokens, cookies, service-account JSON, or private keys into this document or chat.

In Firestore Console, open project `pitalk-9eb51`, verify the document IDs and fields, and confirm no direct browser write created or changed financial records.

## 1. Auth

### Login Google

1. Open `/login`.
2. Sign in with a test Google account.
3. Expect redirect to `/dashboard`.
4. Record UID and profile state.

**Console:** no CORS, 401, 403, or 500; `/api/auth/me` or profile initialization should succeed.

**Firestore:** verify `users/{firebaseUid}`. Verify `wallets/{firebaseUid}` has:

- `giftCredit`
- `piAsset`
- `withdrawableReward`

Also verify `reward_accounts/{firebaseUid}` or the current reward account document used by the backend, and confirm `uid`/document ID is the Firebase UID, not a Pi username.

### Logout

1. Open `/profile`.
2. Select logout.
3. Expect redirect to `/login`.
4. Open a protected route manually and expect login/redirect.

**Console:** no auth or redirect errors.

**Firestore:** verify no wallet, ledger, or profile data is removed during logout.

## 2. Wallet

1. Open `/dashboard` and `/wallet`.
2. Verify the three balances:
   - gift credit
   - Pi asset
   - withdrawable reward
3. Open wallet ledger history and compare it with balance changes.

**Console:** `GET /api/wallet/me` and `GET /api/wallet/ledger` should return 200.

**Firestore:** inspect `wallets/{firebaseUid}` and `ledger` entries matching `userId == firebaseUid`. Confirm `direction`, `amount`, `type`, and `createdAt` are present.

**Stop condition:** no client/browser direct write to `wallets` or `ledger`.

## 3. Gift

Use account A and account B. Record starting balances and a unique idempotency key.

1. Open `/gift`.
2. Send a small test gift from A to B.
3. Verify A gift credit decreases and B gift credit increases by the gift value.
4. Check wallet and ledger history for both accounts.
5. Retry the same idempotency key.
6. Expect the original result and no duplicate balance/ledger change.

**Console:** no CORS/401/403/500. Verify gift response and its idempotency behavior.

**Firestore:** verify:

- `gift_transactions/{operationId}` exists and records the same idempotency key.
- `ledger` contains paired sender debit and receiver credit entries.
- A gift reward may add a reward ledger entry according to the `gift_received` rule.
- No duplicate entries exist for the same idempotency key.

**Stop condition:** sender and receiver changes must be paired and atomic.

## 4. Withdrawal

Use account A and the admin account.

### Submission

1. Open `/reward`.
2. Submit a small withdrawal within A's withdrawable reward.
3. Verify reward is held immediately.
4. Verify a pending withdrawal appears.

**Console:** POST withdrawal should succeed only with valid App Check/auth context; no 401/403/500.

**Firestore:** verify `withdrawal_requests/{requestId}` with `pending`, amount, method, masked account reference, and timestamps. Verify the reward hold as a ledger debit and the wallet amount decrease.

### Admin approve

1. Sign in as admin.
2. Open `/admin/withdrawals`.
3. Approve a pending request.

**Console:** approve endpoint returns 200 for admin and 403 for non-admin.

**Firestore:** status becomes `approved`; audit record appears in `audit_logs`; approval notification appears in `notifications/{uid}/items`.

### Admin reject and refund

1. Create another pending test withdrawal.
2. Admin rejects it with a short reason.
3. Verify status becomes `rejected`.
4. Verify reward is returned and a compensating/refund ledger entry appears.

**Firestore:** confirm no funds remain held, status and reason are updated, and ledger direction is correct.

**Stop condition:** no manual wallet mutation or replay duplicate.

## 5. Reward rules

### Daily login

1. Log in once with account A on a UTC date.
2. Verify `+2` withdrawable reward according to the rule.
3. Log out and log in again the same UTC date.
4. Verify no duplicate `+2`.

**Firestore:** inspect `ledger` for type `reward`, metadata/rule `daily_login`, and a single idempotency key for the user/date.

### Room heartbeat

1. Join a live room.
2. Stay active for at least 10 minutes or trigger the supported heartbeat flow.
3. Repeat heartbeat calls in the same UTC hourly bucket.

**Console:** heartbeat calls should succeed; no duplicate award response.

**Firestore:** verify at most one `+5` room activity ledger entry per room/user/hour bucket. Ledger metadata/rule should identify `room_activity`.

### Gift reward

1. Complete a valid gift.
2. Verify reward floor(gift amount / 10) is credited once.
3. Retry with the gift idempotency key.

**Firestore:** verify `gift_received` reward metadata and a unique gift reward ledger idempotency key.

## 6. Notifications

1. Trigger a gift or withdrawal approval/rejection.
2. Open the bell and `/notifications`.
3. Verify unread badge increments.
4. Verify title, body, relative time, and unread marker.
5. Mark one item read.
6. Mark all read.

**Console:** no 401/403/500. Verify unread-count, read, and read-all endpoints return valid counts.

**Firestore:** inspect `notifications/{firebaseUid}/items/{notificationId}`:

- `read == false` before read.
- `read == true` after mark read.
- `read-all` updates all unread items.

## 7. Leaderboard

1. Open `/leaderboard`.
2. Switch weekly, monthly, and yearly filters.
3. Verify positive reward activity appears in the correct period.
4. Verify rank and highlight for the test account.

**Console:** no CORS/401/403/500.

**Firestore:** verify source entries under `ledger` with `type == "reward"`, and inspect any aggregate/derived leaderboard records used by the backend. Confirm period boundaries exclude older entries.

## 8. Chat

Use accounts A and B in separate browser sessions.

1. Create or open a thread with account B.
2. Send a normal message.
3. Verify both thread lists update.
4. Poll for more than one polling interval and verify the new message appears.
5. Load older messages/pagination if the UI exposes it.
6. Optional: sign in as account C and attempt direct access to A/B thread.

**Console:** no CORS/401/403/500; polling requests should stop cleanly when the tab is hidden or the component unmounts.

**Firestore:** verify `chat_threads/{threadId}` and `chat_threads/{threadId}/messages/{messageId}`. Confirm participants contain only the Firebase UIDs of A and B, message text, sender UID, and timestamps. Confirm account C cannot read or create a thread/message through the API.

## 9. Events

If no events exist, use the existing approved seed procedure from repository scripts rather than creating ad hoc seed records manually.

1. Open `/events`.
2. Verify seeded/active event list.
3. Open event detail and confirm title, description, dates, and emoji.
4. Join an event with account A.
5. Confirm participant count updates.
6. Leave the event and confirm participant count decreases.
7. Test a full-capacity event and confirm a join beyond capacity is rejected.

**Console:** join/leave requests should return 200/appropriate 409; no CORS/401/403/500. Non-admin event create/update should return 403.

**Firestore:** verify:

- `events/{eventId}` fields are intact.
- `event_participants/{eventId}/users/{firebaseUid}` exists after join.
- Participant subdocument disappears after leave.
- Capacity is enforced without negative participant counts.

## 10. Voice Room

1. Open `/explore` or the room list.
2. Confirm room categories: musik, game, ngobrol, edukasi, lainnya.
3. Create a room with each category as appropriate.
4. Verify room appears in the list.
5. Join and leave with account B.
6. Verify listener count increments/decrements and never becomes negative.

**Console:** no CORS/401/403/500. LiveKit may remain disabled and should show a stub/unavailable state rather than a credential error.

**Firestore:** verify `voice_rooms/{roomId}` and `voice_rooms/{roomId}/members/{firebaseUid}`. Confirm `listenerCount`, `category`, `hostId`, and membership timestamps.

## 11. Match

Use accounts A and B in separate sessions.

1. Set discoverable profiles and gender/age preferences.
2. Open `/match`.
3. Join matching queue from account A.
4. Join from account B with compatible preferences.
5. Verify both receive `matched` and the same `roomId`.
6. Open the matched room.
7. Leave/cancel and verify queue cleanup.

**Console:** no CORS/401/403/500. Status polling should transition idle → waiting → matched.

**Firestore:** verify `match_queue/{firebaseUid}`:

- waiting users contain preferences and `status: "waiting"`.
- matched users contain `status: "matched"` and the same `roomId`.
- leave/cancel removes or updates queue state consistently.

Verify `voice_rooms/{roomId}` and its member subdocuments contain both matched UIDs.

## 12. Explore

Use account A and at least one discoverable account B.

1. Open `/explore`.
2. Filter gender: male, female, any.
3. Filter age range with valid and invalid minimum/maximum values.
4. Verify users outside filters are not returned.
5. Verify own account is excluded.

**Console:** no CORS/401/403/500. Invalid ranges should return validation feedback, not server failure.

**Firestore:** verify results correspond to `users.isDiscoverable == true`, `users.gender`, and calculated age from `users.birthYear`. Paginate if a cursor is returned.

## 13. Profile

1. Open `/profile`.
2. Edit:
   - gender
   - birthYear
   - genderPreference
   - ageRangePreference
   - bio
   - discoverable status
3. Save and refresh.
4. Verify values persist.
5. Log out and log in again.
6. Verify profile remains associated with the same Firebase UID.

**Console:** no CORS/401/403/500. Invalid values should return validation feedback.

**Firestore:** verify `users/{firebaseUid}` contains the new fields and `updatedAt`. Confirm no write occurs to `wallets`, `ledger`, or reward accounts.

## 14. Public readiness checks

Run after the feature checklist:

```powershell
curl.exe -i "https://pitalk-production.up.railway.app/health"
curl.exe -i "https://pitalk-production.up.railway.app/ready"
```

Expect HTTP 200 and a response identifying the backend/Firebase-ready state.

Open:

```text
https://pitalk-eight.vercel.app
https://pitalk-eight.vercel.app/login
https://pitalk-eight.vercel.app/dashboard
```

Confirm protected routes require login and public assets load without CORS errors.

## 15. QA result template

Record one row per feature:

| Feature | Account(s) | Result | Evidence | Defect/ID |
|---|---|---|---|---|
| Auth | A | Pass/Fail | Screenshot + Console/Network filter |  |
| Wallet | A | Pass/Fail | Wallet and ledger values |  |
| Gift | A → B | Pass/Fail | Gift and ledger IDs |  |
| Withdrawal approve | A + Admin | Pass/Fail | Request ID |  |
| Withdrawal reject/refund | A + Admin | Pass/Fail | Request ID + refund ledger ID |  |
| Rewards | A | Pass/Fail | Ledger IDs |  |
| Notifications | A | Pass/Fail | Notification IDs |  |
| Leaderboard | A/B | Pass/Fail | Filter + rank |  |
| Chat | A/B/C | Pass/Fail | Thread/message IDs |  |
| Events | A + Admin | Pass/Fail | Event/participant IDs |  |
| Rooms | A/B | Pass/Fail | Room/member IDs |  |
| Match | A/B | Pass/Fail | Queue/room IDs |  |
| Explore | A/B | Pass/Fail | Filter result IDs |  |
| Profile | A | Pass/Fail | Firebase UID + fields |  |

## Stop conditions

Stop QA or report a blocking defect if:

- Any financial balance or ledger is changed by a browser/client write.
- A replay creates duplicate financial entries or balance changes.
- Unauthorized users can approve/reject withdrawal, read non-participant chat, or mutate wallets.
- CORS, 401, 403, or 500 is reproducible across a core action.
- `/health` or `/ready` does not return 200.
- Service-account JSON or secrets appear in Console, Network, screenshots, or logs.
- Production Firebase collections or financial boundaries are changed.
