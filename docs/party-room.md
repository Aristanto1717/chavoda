# Party Room

Party Rooms are backend-managed rooms with ten microphone seats. The API uses Firebase Authentication bearer tokens and Firebase Admin/Firestore. Firestore client writes remain denied; LiveKit stays disabled/stubbed and this feature does not affect wallet, ledger, reward, or withdrawal records.

## Firestore schema

- `rooms/{roomId}`: `id`, `name`, `description`, `category`, `type` (`public`, `password`; legacy `private` is normalized to locked visibility), `visibility` (`public` or `locked`), optional server-only `passwordHash`, `hostId`, `hostName`, fixed `seatCount: 10`, `listenerCount`, `isLive`, `rules`, `welcomeMessage`, `announcement`, timestamps.
- `rooms/{roomId}/seats/{seatNumber}`: seat number 1–10, optional occupant `userId`/`userName`, `status` (`empty`, `occupied`, `locked`), explicit `locked` and logical `micEnabled` fields, and optional `joinedAt`. The host starts in occupied seat 1.
- `rooms/{roomId}/members/{uid}`: Firebase UID, role (`host`, `moderator`, `speaker`, `listener`), logical `micEnabled` state, join timestamp, and optional `actingHost`, `appointedBy`, and `appointedAt` fields.
- `rooms/{roomId}/messages/{messageId}`: server-created `{ id, senderId, senderName, text, createdAt }` message; text is up to 500 characters.
- `rooms/{roomId}/micRequests/{uid}`: Firebase UID, display name, status (`pending`, `approved`, `rejected`), request timestamp.
- `rooms/{roomId}/invites/{uid}`: target Firebase UID, inviter UID, status (`pending`, `accepted`, `declined`, `expired`, `revoked`), creation timestamp, and `expiresAt` (24 hours after issue).
- `rooms/{roomId}/bans/{uid}`: banned Firebase UID, banning moderator UID, reason, creation timestamp.
- `party_room_host_locks/{hostUid}`: active room ID for the host, written atomically with room creation and deleted when that room is closed.

Password room hashes are generated with salted scrypt and are removed from all API room responses. A `password` room has public visibility and still requires its password to join. A locked room is not listed and can only be opened/joined by its host, an existing member, or a user with a valid pending/accepted invitation. For compatibility, documents without `visibility` are treated as public unless their legacy `type` is `private`, which is treated as locked. No backfill is required for reads.

## Endpoints

All endpoints require `Authorization: Bearer <Firebase ID token>`.

| Method | Path | Purpose |
|---|---|---|
| `POST` | `/api/party-rooms` | Create a room; creates ten seats and host membership atomically. |
| `GET` | `/api/party-rooms?cursor=<roomId>&category=<category>&excludeMine=true` | List live public rooms, up to 20 per page; excludes the caller's own room by default. |
| `GET` | `/api/party-rooms/mine` | Return the caller's active hosted or moderated room, or `{ "room": null }`. |
| `GET` | `/api/party-rooms/random?category=<category>&minAge=<age>&maxAge=<age>&minSpeakers=<count>&maxSpeakers=<count>` | Select a random public, non-password room matching filters; returns `{ "roomId": null }` when there is no match. |
| `GET` | `/api/party-rooms/invites/me` | List the caller's pending, unexpired invitations. |
| `GET` | `/api/party-rooms/:id` | Read room, seats, and members; only host/moderators receive pending mic requests. |
| `POST` | `/api/party-rooms/:id/join` | Join as listener; password rooms accept `{ "password": "..." }`. |
| `POST` | `/api/party-rooms/:id/leave` | Leave idempotently and clear an occupied seat. A host leaving does not close the room. |
| `POST` | `/api/party-rooms/:id/seats/:seatNumber/take` | A member takes an empty, unlocked seat directly; seat 1 is reserved for the room owner. |
| `POST` | `/api/party-rooms/:id/me/mic` | Set `{ "micEnabled": true/false }` for the caller's own occupied host/moderator/speaker seat. |
| `POST` | `/api/party-rooms/:id/mic-request` | Add or replay the caller's pending microphone request. |
| `POST` | `/api/party-rooms/:id/mic-requests/:uid/approve` | Host/moderator allocates an available seat and assigns speaker role. |
| `POST` | `/api/party-rooms/:id/mic-requests/:uid/reject` | Host/moderator rejects a pending request. |
| `POST` | `/api/party-rooms/:id/seats/:seatNumber/lock` | Host/moderator sets `{ "locked": true/false }` on a non-host seat, occupied or empty; a locked occupied seat stays occupied until its member leaves. |
| `POST` | `/api/party-rooms/:id/lock` | Host or acting host sets `{ "locked": true/false }` to change room visibility. |
| `POST` | `/api/party-rooms/:id/seats/:seatNumber/mute` | Host/moderator sets `{ "muted": true/false }` on an occupied seat. |
| `POST` | `/api/party-rooms/:id/members/:uid/kick` | Host/moderator removes a member; defaults to banning, optional `{ "ban": false }`. |
| `POST` | `/api/party-rooms/:id/moderators` | Host or acting host appoints `{ "uid": "<member Firebase UID>" }`. |
| `DELETE` | `/api/party-rooms/:id/moderators/:uid` | Room owner removes a moderator; a seated moderator remains a speaker. |
| `GET` | `/api/party-rooms/:id/invites` | Host/moderator lists active pending/accepted invitations. |
| `POST` | `/api/party-rooms/:id/invites` | Host/moderator invites with `{ "targetUid": "<Firebase UID>" }`, `{ "targetUsername": "<username>" }`, or `{ "targetChavodaId": "<ID>" }`; legacy `{ "uid": "<Firebase UID>" }` remains accepted. |
| `POST` | `/api/party-rooms/:id/invites/accept` | Invitee accepts their own valid invitation. |
| `POST` | `/api/party-rooms/:id/invites/decline` | Invitee declines their own valid invitation. |
| `POST` | `/api/party-rooms/:id/invites/:uid/revoke` | Host/moderator revokes an active invitation. |
| `POST` | `/api/party-rooms/:id/close` | Host closes the room. |
| `GET` | `/api/party-rooms/:id/messages?cursor=<messageId>` | Read up to 50 messages; members only; cursor pages older messages. |
| `POST` | `/api/party-rooms/:id/messages` | Send `{ "text": "..." }`; members only, rate limited. |

Room creation accepts `name`, optional `description`, `category` (`musik`, `game`, `ngobrol`, `edukasi`, `lainnya`), `visibility` (defaults to `public`), optional `type` (`public` or `password`), password only for password rooms, `rules`, `welcomeMessage`, and `announcement`. A password room cannot have locked visibility.

## Web room UI

The `/rooms/[roomId]` page uses a dark-purple layout with the room header and announcement, a responsive five-column by two-row microphone grid, a separate participant list, room chat, and bottom controls. Seat 1 is reserved for the host; seats 2–10 are for speakers. Missing seat records render as empty positions so the grid always contains exactly ten seats, and listeners never appear in microphone seats. Joined listeners are shown with the `Tamu` badge. Locked invitees can accept/decline from the room page or the notification center.

Members can take any available unlocked microphone seat directly; taking a seat changes a listener to speaker in the same Firestore transaction. If no speaker seat is open, a listener can raise a hand and queue a mic request. The app-level room session polls room state every three seconds while visible and stays alive when the room page is minimized; its draggable round bubble restores the room, confirms before leaving, and persists its clamped screen position in `localStorage`. Hosts/moderators can approve or reject queued requests, mute speakers, kick members, and lock/unlock non-host seats; locking an occupied seat preserves its occupant and keeps the seat locked after they leave or are kicked. The host can lock/unlock room visibility; the acting host can do so while the owner is away. Hosts/moderators can invite by Firebase UID, username, or Chavoda ID; invitees receive an in-app notification and invitations expire after 24 hours. Room detail and chat refresh every three seconds while the tab is visible; only host/moderators receive requests through the room detail endpoint. Chat reads and writes are restricted to room members; messages are limited to 500 characters, support cursor pagination, and sending is rate limited. Initial loading, load failure, and refresh failure are surfaced in the UI.

Selecting an occupied microphone seat opens a profile action sheet with available public profile details, gift, friendship, and chat actions. Gift delivery uses the existing backend gift transaction with a fresh idempotency key and refreshes the sender wallet after success; wallet/ledger mutations remain backend-only. Direct one-to-one chat is available only to friends. Creating a thread and reading or sending messages requires reciprocal friendship records; otherwise the backend returns `403 NOT_FRIENDS`, including for an older thread after unfriend. The “Lainnya” sheet includes room details, share link, invites, moderator management, room lock, and host close controls. A host can remove a moderator; a seated moderator returns to speaker role.

The public profile endpoint returns only the target UID, display name, avatar URL, gender, derived age, and bio; it does not expose email, exact birth year, or matching preferences. Profiles marked non-discoverable are not returned to other users.

The dashboard and Explore show the active hosted room in `Room Saya`, with open/close actions and an invite form for locked rooms. Explore's public Party Room list omits the caller's own room. `Room Acak` filters by category, host age, and occupied microphone seats. A selected password room opens its password prompt rather than bypassing the password.

Mic controls update only the caller's logical `micEnabled` state; moderator mute controls update another seated speaker's state. Since LiveKit is disabled/stubbed, neither action connects to audio or grants a client permission to publish audio; “mute” is logical state plus UI feedback only. An open seat is taken directly; Raise Hand only submits a request when seats 2–10 are occupied or locked. Gifts can be sent in-room to another participant through the existing wallet-backed gift API. More contains room rules and moderation/host actions, and Leave Room uses the room membership lifecycle.

## Business rules

- Seat 1 belongs to the host; maximum simultaneous speakers is ten (host plus nine others).
- A host may have only one live Party Room. Creation checks `rooms` for a live room owned by that host and atomically creates a per-host lock; a second active room returns `409` with the active `roomId` when available. Close the existing room using `POST /api/party-rooms/:id/close` before creating another. Closing clears the host lock.
- Seat allocation and speaker-role change happen in one Firestore transaction. A member can occupy only one seat. Seat 1 is owner-only; a moderator or speaker can take another unlocked empty seat, and the host may also take a locked empty seat.
- A listener joins the room before submitting a mic request. If any speaker seat (2–10) is empty and unlocked, the request returns `409 SEAT_AVAILABLE` and the listener should take that seat. Requests are idempotent and queue only when all speaker seats are occupied or locked. Approval allocates only an unlocked empty seat from 2–10 and returns `409` while none is available.
- Join and leave are idempotent by Firebase UID membership: repeated join does not increment `listenerCount` again, and repeated leave does not decrement it again.
- Banned users cannot rejoin. A kick clears any occupied seat and, by default, records a ban. Any member, including the host, can leave. Host leave removes the host membership and clears seat 1 while leaving `isLive` unchanged; the first moderator appointed by the host becomes acting host. The owner can rejoin as host and take seat 1; this clears the acting-host flag. Closing a room remains an explicit owner action.
- Every authorization rule is enforced by the backend; hiding a control in the UI is not authorization.
- Only the host, moderator, or speaker can set their own mic state, and only for their own occupied seat. Listeners cannot toggle a microphone.
- Only host/moderators can mute another occupied speaker, lock/unlock non-host seats, approve/reject mic requests, kick members, or invite users. A locked occupied seat remains occupied; on leave/kick it becomes empty but stays locked. A target host cannot be muted or kicked; self-kick is invalid. Muting another user is separate from self-mic.
- Only the host or acting host can appoint moderators; only the room owner can close the room. A regular moderator cannot appoint another moderator or change room visibility.
- Closed rooms reject join and mic-request actions. Existing legacy `/api/voice/rooms` endpoints and the `voice_rooms` collection remain separate.
- Invite lookups resolve usernames/Chavoda IDs to Firebase UIDs; membership and invitation documents always use the Firebase UID as identity. Invitation create/accept/decline/revoke and locked-room access are checked by the backend, not by UI state.
- Firestore client writes remain denied for Party Room documents, nested data, invite notifications, and audit records. Room reads are limited to signed-in users for public rooms and to the host/member/valid invitee for locked rooms. Seats, members, mic requests, and messages are readable only by members; invites are readable by the invitee and host/moderators.

## Permission matrix

| Action | Host | Acting host | Moderator | Speaker | Listener |
|---|---:|---:|---:|---:|---:|
| Toggle own mic state (occupied seat required) | Yes | Yes | Yes | Yes | No |
| Take an empty, unlocked seat (seat 1 owner-only) | Yes | Yes (except seat 1) | Yes (except seat 1) | Yes (except seat 1) | Yes (except seat 1) |
| Mute/unmute another seated speaker | Yes | Yes | Yes | No | No |
| Lock/unlock a non-host seat | Yes | Yes | Yes | No | No |
| Approve/reject mic request | Yes | Yes | Yes | No | No |
| Kick another room member (never host/self) | Yes | Yes | Yes | No | No |
| Invite a user | Yes | Yes | Yes | No | No |
| Lock/unlock room visibility | Yes | Yes | No | No | No |
| Appoint moderator | Yes | Yes | No | No | No |
| Remove moderator | Yes | No | No | No | No |
| Close room | Yes | No | No | No | No |
| Leave room | Yes | Yes | Yes | Yes | Yes |

`POST /me/mic` only changes the caller's seat and member `micEnabled` fields. `POST /seats/:seatNumber/mute` is a moderation action: it changes another speaker's mic state, rejects attempts to mute the host, and writes a moderation audit entry. Seat takes and denials, mic requests blocked by an available seat, seat/room locks, invite creation, approvals, and other moderation actions are audited. All moderation actions return `403` for unauthorized roles; invalid targets use `400`, while missing rooms, seats, or users use `404`.

Direct chat (`/api/chat/threads`) is restricted to current reciprocal friends at thread creation, thread listing, message reads, and message sends. Removing either friendship record blocks further access and returns `403 NOT_FRIENDS`; the friend check is performed inside message-send/thread-create transactions where writes occur.

## Firestore indexes and deployment

The checked-in indexes include room discovery/visibility, host active-room lookup, and collection-group invite lookup. Deploy indexes only when intentionally applying the repository configuration:

```powershell
firebase deploy --only firestore:indexes
```

Rules are also updated in `firebase/firestore.rules` and may be deployed separately with `firebase deploy --only firestore:rules`. No production deployment was run as part of this change.

## Mic request flow

1. The user joins the room and is added as a `listener`.
2. If any speaker seat (2–10) is empty and unlocked, use `POST /seats/:seatNumber/take`; `POST /mic-request` instead returns `409 SEAT_AVAILABLE`.
3. If all speaker seats are occupied or locked, `POST /mic-request` creates/replays a pending request keyed by Firebase UID.
4. The room detail endpoint exposes pending requests to room members; the UI presents approve/reject actions only to host/moderators.
5. A host/moderator approves. A Firestore transaction reads room membership, ban/request state, and all ten seats, chooses the first unlocked empty seat from 2–10, marks it occupied, updates the member role to `speaker`, and marks the request approved atomically.
6. If no unlocked seat is available, approval returns `409`; the request stays pending until capacity is available or a moderator rejects it.

No LiveKit credentials or tokens are needed for seat management. LiveKit integration remains a future step.
