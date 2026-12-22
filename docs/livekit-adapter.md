# LiveKit Adapter Activation

LiveKit is disabled by default. `FEATURE_LIVEKIT_ENABLED=false` returns stub rooms/tokens and `GET /api/voice/rooms/:id/token` reports `stub: true`. Set `FEATURE_LIVEKIT_ENABLED=true` only on a staging backend after LiveKit credentials are stored in staging Secret Manager.

## Environment variables

- `FEATURE_LIVEKIT_ENABLED=true`
- `LIVEKIT_API_KEY`
- `LIVEKIT_API_SECRET`
- `LIVEKIT_URL`, for example `wss://project.livekit.cloud`

Store API key and secret in Cloud Run Secret Manager or another server-side secret store. Never expose them in frontend environment variables or logs.

## Activation

1. Create or select the LiveKit project and obtain server API credentials.
2. Configure `LIVEKIT_URL`, `LIVEKIT_API_KEY`, and `LIVEKIT_API_SECRET` in the backend environment.
3. Set `FEATURE_LIVEKIT_ENABLED=true` and deploy.
4. Create a room and call `GET /api/voice/rooms/:id/token` to verify a real LiveKit token.

## Adapter behavior

- Disabled: room and token values use `stub-` prefixes and `stub: true`.
- Enabled: room creation uses `RoomServiceClient`, tokens use `AccessToken` with `roomJoin` grant, and room ending calls LiveKit deletion.

## Cost and security

LiveKit usage may incur usage-based voice hosting cost. Use time-to-live limits, room teardown, and monitoring before production scaling. Check LiveKit project quotas and billing before staging load tests. Tokens are short-lived credentials and must not be written to audit logs or returned to unauthed users. The backend audits token issuance metadata only; it never stores the JWT.

Production keeps `FEATURE_LIVEKIT_ENABLED=false` until staging end-to-end validation passes.

## Staging frontend voice test

1. Deploy the frontend and set `FEATURE_LIVEKIT_ENABLED=true` on the staging backend.
2. Open the staging frontend with two test accounts.
3. In the `/explore` page, create or open the same room on both accounts.
4. Use "Ambil Token" and "Gabung Voice" on each account.
5. Confirm that the browser requests microphone permission only after clicking "Gabung Voice".
6. Confirm both participant names appear and remote audio is audible in both accounts.
7. Test mute/unmute on one account and confirm the participant state changes.
8. Leave from both accounts and confirm tracks disconnect and the room returns to `/explore`.
9. Repeat the test through `/match`; after a match, use "Gabung Panggilan" and repeat steps 5-8.
