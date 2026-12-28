# Chavoda Reward Rules

## Room activity reward

Reward voice room adalah `5` withdrawable reward setelah bukti server menunjukkan pengguna berpartisipasi selama minimal `10` menit dalam satu bucket jam UTC.

The room rule uses this idempotency key:

```text
room-reward:{roomId}:{uid}:{YYYY-MM-DDTHH}
```

Replay or repeated heartbeat calls use the same key, so they cannot grant the reward twice in the same room/user/hour bucket. The ledger reward entry is recorded only through the backend Admin SDK path.

## LiveKit participation evidence

A heartbeat is eligible for reward only when all conditions below are true:

1. `FEATURE_LIVEKIT_ENABLED=true` on the backend.
2. The Firebase voice-room membership exists for the authenticated Firebase UID.
3. The server-derived joined timestamp is within the documented range of 10–240 minutes.
4. Server-side LiveKit verification confirms that the UID is currently a participant in the matching LiveKit room.

The heartbeat route does not accept `durationMinutes` from the client. It calculates elapsed time from the server-side Firestore membership document. The LiveKit adapter calls `RoomServiceClient.listParticipants(roomName)` and compares `participant.identity` with the authenticated Firebase UID.

If LiveKit is disabled, the heartbeat succeeds for telemetry only and returns `rewardEligible=false` / `awarded=false`. No reward is awarded.

If LiveKit is enabled but participant verification fails, times out, or the LiveKit API is unavailable, no reward is awarded:

- Participant absent: HTTP `403`, `LIVEKIT_PARTICIPANT_NOT_FOUND`.
- LiveKit verification unavailable: HTTP `502`, `LIVEKIT_PARTICIPATION_UNAVAILABLE`.

Leaving a room does not award room activity. Reward is granted only from a heartbeat that passes LiveKit participation verification.

## Presence metadata is not audio proof

Room membership and heartbeat metadata are supporting evidence only. They prove that the application expected a joined session and that elapsed membership metadata reached the threshold.

They do not prove continuous microphone activity, speaking, audio quality, or user attention. Chavoda does not use audio recording or Firebase Storage for reward decisions.

This rule is therefore intentionally bounded to documented presence evidence:

- Valid participant identity in LiveKit.
- Valid room membership.
- Server-derived elapsed membership duration.
- Maximum elapsed duration of 240 minutes per heartbeat.
- Maximum one reward per room/user/hour UTC bucket.

The implementation may be tightened later to use LiveKit session records or microphone state, but no Storage-based evidence or client-supplied duration is used for the current rule.
