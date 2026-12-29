# Party Room

Party Rooms are backend-managed rooms with ten microphone seats. The API uses Firebase Authentication bearer tokens and Firebase Admin/Firestore. Firestore client writes remain denied; LiveKit stays disabled/stubbed and this feature does not affect wallet, ledger, reward, or withdrawal records.

## Firestore schema

- `rooms/{roomId}`: `id`, `name`, `description`, `category`, `type` (`public`, `private`, `password`), optional server-only `passwordHash`, `hostId`, `hostName`, fixed `seatCount: 10`, `listenerCount`, `isLive`, `rules`, `welcomeMessage`, `announcement`, timestamps.
- `rooms/{roomId}/seats/{seatNumber}`: seat number 1–10, optional occupant `userId`/`userName`, `status` (`empty`, `occupied`, `locked`), `micEnabled`, and optional `joinedAt`. The host starts in occupied seat 1.
- `rooms/{roomId}/members/{uid}`: Firebase UID, role (`host`, `moderator`, `speaker`, `listener`), logical `micEnabled` state, and join timestamp.
- `rooms/{roomId}/messages/{messageId}`: server-created `{ id, senderId, senderName, text, createdAt }` message; text is up to 500 characters.
- `rooms/{roomId}/micRequests/{uid}`: Firebase UID, display name, status (`pending`, `approved`, `rejected`), request timestamp.
- `rooms/{roomId}/invites/{uid}`: target Firebase UID, inviter UID, creation timestamp.
- `rooms/{roomId}/bans/{uid}`: banned Firebase UID, banning moderator UID, reason, creation timestamp.
- `party_room_host_locks/{hostUid}`: active room ID for the host, written atomically with room creation and deleted when that room is closed.

Password room hashes are generated with salted scrypt and are removed from all API room responses. A `private` room requires an invite; a `password` room requires its password. Only public, live rooms appear in the public listing.

## Endpoints

All endpoints require `Authorization: Bearer <Firebase ID token>`.

| Method | Path | Purpose |
|---|---|---|
| `POST` | `/api/party-rooms` | Create a room; creates ten seats and host membership atomically. |
| `GET` | `/api/party-rooms?cursor=<roomId>` | List public rooms, up to 20 per page. |
| `GET` | `/api/party-rooms/:id` | Read room, seats, members, and pending mic requests. |
| `POST` | `/api/party-rooms/:id/join` | Join as listener; password rooms accept `{ "password": "..." }`. |
| `POST` | `/api/party-rooms/:id/leave` | Leave idempotently and clear an occupied seat if present. |
| `POST` | `/api/party-rooms/:id/me/mic` | Set `{ "micEnabled": true/false }` for the caller's own occupied host/moderator/speaker seat. |
| `POST` | `/api/party-rooms/:id/mic-request` | Add or replay the caller's pending microphone request. |
| `POST` | `/api/party-rooms/:id/mic-requests/:uid/approve` | Host/moderator allocates an available seat and assigns speaker role. |
| `POST` | `/api/party-rooms/:id/mic-requests/:uid/reject` | Host/moderator rejects a pending request. |
| `POST` | `/api/party-rooms/:id/seats/:seatNumber/lock` | Host/moderator sets `{ "locked": true/false }` on an empty seat. |
| `POST` | `/api/party-rooms/:id/seats/:seatNumber/mute` | Host/moderator sets `{ "muted": true/false }` on an occupied seat. |
| `POST` | `/api/party-rooms/:id/members/:uid/kick` | Host/moderator removes a member; defaults to banning, optional `{ "ban": false }`. |
| `POST` | `/api/party-rooms/:id/moderators` | Host appoints `{ "uid": "<member Firebase UID>" }`. |
| `POST` | `/api/party-rooms/:id/invites` | Host/moderator invites `{ "uid": "<Firebase UID>" }`. |
| `POST` | `/api/party-rooms/:id/close` | Host closes the room. |
| `GET` | `/api/party-rooms/:id/messages?cursor=<messageId>` | Read up to 50 messages; members only; cursor pages older messages. |
| `POST` | `/api/party-rooms/:id/messages` | Send `{ "text": "..." }`; members only, rate limited. |

Room creation accepts `name`, optional `description`, `category` (`musik`, `game`, `ngobrol`, `edukasi`, `lainnya`), optional `type`, password only for password rooms, `rules`, `welcomeMessage`, and `announcement`.

## Web room UI

The `/rooms/[roomId]` page uses a dark-purple layout with the room header and announcement, a responsive five-column by two-row microphone grid, a separate participant list, room chat, and bottom controls. Seat 1 is reserved for the host; seats 2–10 are for speakers. Missing seat records render as empty positions so the grid always contains exactly ten seats, and listeners never appear in microphone seats. The participant list separates host, speakers, and listeners and shows a dynamic listener count.

Listeners can request a microphone; hosts/moderators can approve or reject requests, mute speakers, kick members, and lock/unlock empty seats. Room details, pending requests, and chat refresh every three seconds while the tab is visible. Chat reads and writes are restricted to room members; messages are limited to 500 characters, support cursor pagination, and sending is rate limited. Initial loading, load failure, and refresh failure are surfaced in the UI.

Mic controls update only the caller's logical `micEnabled` state; moderator mute controls update another seated speaker's state. Since LiveKit is disabled/stubbed, neither action connects to audio or grants a client permission to publish audio. Raise Hand submits the existing mic request flow, Gifts links to the gift page, More contains room rules and moderation/host actions, and Leave Room uses the room membership lifecycle.

## Business rules

- Seat 1 belongs to the host; maximum simultaneous speakers is ten (host plus nine others).
- A host may have only one live Party Room. Creation checks `rooms` for a live room owned by that host and atomically creates a per-host lock; a second active room returns `409` with the active `roomId` when available. Close the existing room using `POST /api/party-rooms/:id/close` before creating another. Closing clears the host lock.
- Seat allocation and speaker-role change happen in one Firestore transaction. Locked or occupied seats are never allocated.
- A listener joins the room before submitting a mic request. The request stays pending until a host/moderator approves or rejects it. If all seats are occupied/locked, it remains queued and approval returns `409` until a seat is available.
- Join and leave are idempotent by Firebase UID membership: repeated join does not increment `listenerCount` again, and repeated leave does not decrement it again.
- Banned users cannot rejoin. A kick clears any occupied seat and, by default, records a ban. Any member, including the host, can leave; closing a room is a separate host action.
- Every authorization rule is enforced by the backend; hiding a control in the UI is not authorization.
- Only the host, moderator, or speaker can set their own mic state, and only for their own occupied seat. Listeners cannot toggle a microphone.
- Only host/moderators can mute another occupied speaker, lock/unlock empty seats, approve/reject mic requests, kick members, or invite users. A target host cannot be muted or kicked; self-kick is invalid. Muting another user is separate from self-mic.
- Only the host can appoint moderators or close the room. A moderator cannot appoint another moderator.
- Closed rooms reject join and mic-request actions. Existing legacy `/api/voice/rooms` endpoints and the `voice_rooms` collection remain separate.

## Permission matrix

| Action | Host | Moderator | Speaker | Listener |
|---|---:|---:|---:|---:|
| Toggle own mic state (occupied seat required) | Yes | Yes | Yes | No |
| Mute/unmute another seated speaker | Yes | Yes | No | No |
| Lock/unlock an empty seat | Yes | Yes | No | No |
| Approve/reject mic request | Yes | Yes | No | No |
| Kick another room member (never host/self) | Yes | Yes | No | No |
| Invite a user | Yes | Yes | No | No |
| Appoint moderator | Yes | No | No | No |
| Leave room | Yes | Yes | Yes | Yes |

`POST /me/mic` only changes the caller's seat and member `micEnabled` fields. `POST /seats/:seatNumber/mute` is a moderation action: it changes another speaker's mic state, rejects attempts to mute the host, and writes a moderation audit entry. All moderation actions return `403` for unauthorized roles; invalid targets use `400`, while missing rooms, seats, or users use `404`.

## Mic request flow

1. The user joins the room and is added as a `listener`.
2. `POST /mic-request` creates a pending request keyed by that user's Firebase UID. Repeated requests while pending return the same pending request.
3. The room detail endpoint exposes pending requests to the room UI.
4. A host/moderator approves. A Firestore transaction reads room membership, ban/request state, and all ten seats, chooses the first `empty` seat, marks it occupied, updates the member role to `speaker`, and marks the request approved atomically.
5. If no seat is available, approval returns `409`; the request stays pending until capacity is available or a moderator rejects it.

No LiveKit credentials or tokens are needed for seat management. LiveKit integration remains a future step.
