# Chavoda Staging/Live Manual QA Checklist

Use two test accounts, one admin account, and the staging Firebase project. Do not use production financial funds or real payout methods.

## 1. Google login and profile

1. Open `/login` and sign in with a new Google account.
2. Expect redirect to `/dashboard`.
3. Verify Firestore `users/{uid}`, `wallets/{uid}`, and `rewards/{uid}` exist.
4. Verify UID is Firebase UID; Pi username is not used as the key.

## 2. Dashboard and wallet

1. Open `/dashboard`.
2. Expect gift credit, Pi asset, and withdrawable reward to be visible.
3. Open `/wallet`.
4. Expect ledger history or a clear empty state.

## 3. Gift flow

1. Sign in as account A and open `/gift`.
2. Select Love and send quantity 1 to account B UID.
3. Expect sender giftCredit decrease by 20 and receiver increase by 20.
4. Verify two ledger entries: sender debit and receiver credit.
5. Repeat with the same idempotency key and expect no double balance change.

## 4. Withdrawal flow

1. Open `/reward` as account A.
2. Submit withdrawal for an amount within withdrawableReward.
3. Expect reward hold immediately, pending request, and debit ledger entry.
4. Repeat with the same key and expect no double hold.
5. As admin, approve the request. Status becomes approved and no refund ledger entry appears.
6. Reject a separate pending request. Status becomes rejected and reward returns via credit refund ledger entry.

## 5. Reward earning rules

1. Complete a valid gift; expect reward floor(giftAmount / 10).
2. Report room activity 10 minutes or more; expect +5 once per UTC hourly bucket.
3. Login first time each UTC date; expect +2 once.
4. Repeat the same idempotency rule and verify no duplicate award.

## 6. Notifications

1. Trigger gift or withdrawal approve/reject.
2. Open the bell or `/notifications`.
3. Expect title/body, unread marker, and relative time.
4. Mark one read and then mark all read; UI unread count and Firestore read flags update.

## 7. Leaderboard

1. Open `/leaderboard`.
2. Switch weekly, monthly, yearly.
3. Expect only users with positive reward credit in each period.
4. Verify own row/podium highlight and rank.

## 8. Voice room and category

1. Open `/explore`.
2. Filter by category and create a room with valid category.
3. Verify room appears in Firestore and list.
4. Join and leave; listenerCount increases/decreases without negative values.
5. Request token; default flag false expects stub and `Voice belum aktif`.

## 9. Random match

1. Log in on account A and B in separate sessions.
2. Both open `/match` and start searching.
3. After second join, both status become matched with the same roomId.
4. Open room and leave/cancel; queue and UI remain consistent.

## 10. Chat

1. Create/open thread between account A and B.
2. Send a 1000-character or less message.
3. Verify thread list and ordered subcollection messages.
4. Wait for 3-second polling and see the other account's message.
5. Send as account C; expect 403 for non-participant thread access.

## 11. Events

1. Run `node scripts/seed-events.mjs` with staging credentials.
2. Open `/events`; expect two active seeded events.
3. Open event detail and verify title, description, dates, emoji.
4. Non-admin POST/PATCH event expects 403; admin action succeeds.

## 12. Logout and redirect

1. Open `/profile` and sign out.
2. Expect redirect to `/login`.
3. Protected pages should remain inaccessible until login.

## 13. Adapter status

1. Keep Pi and LiveKit flags false in staging.
2. `/api/pi/status` returns disabled; Pi payment returns 503.
3. LiveKit token returns stub true and UI stays "Segera hadir".

## 14. Go-live stop conditions

Stop deployment if:

- Any client write to wallets/rewards/ledger succeeds.
- Replay creates duplicate ledger/wallet changes.
- Admin or auth bypass returns success.
- Service-account secret or ID token appears in logs/browser.
- `/ready` does not reflect Firestore readiness.
