# Social and Admin Features

## Event participation

- Event participants are stored in `event_participants/{eventId}/users/{uid}`.
- `POST /api/events/:id/join` adds the authenticated UID once.
- `GET /api/events/:id/participants` returns the participant count and public profile summary.
- The event detail page shows "Ikut Sekarang", participant count, and participant names.
- Client Firestore writes remain disabled.

## Friends

- Friend relationships are stored at `friendships/{uid}/friends/{friendUid}`.
- Pending, accepted, and rejected requests are stored in `friend_requests`.
- Available endpoints:
  - `POST /api/friends/requests`
  - `POST /api/friends/requests/:id/accept`
  - `POST /api/friends/requests/:id/reject`
  - `GET /api/friends`
- Sending a request to yourself is rejected.
- Repeating the same request is idempotent.
- The profile page can search users and manage incoming requests.
- The chat page and gift page use accepted friends for direct receivers.
- All writes remain server-side through Firebase Admin.

## Admin panel

- `/admin` is protected by frontend profile-role checks and backend `requireAdmin`.
- Tabs: Withdrawals, Events, Users, Audit Logs, and Metrics.
- `GET /api/admin/users` and `PATCH /api/admin/users/:uid/role` manage the minimum public user fields and role.
- `GET /api/admin/audit-logs` exposes only non-secret audit metadata.
- `GET /api/admin/metrics` exposes the existing instance metrics summary.
- Admins cannot change their own role.
- Wallets, rewards, ledger, and withdrawal balances are never returned or mutated directly by the admin panel.

## Security

Firestore rules deny client writes to event participants, friend requests, friendships, users, audit logs, and financial collections. Backend routes continue to use Firebase Admin transactions or batched writes as appropriate.
