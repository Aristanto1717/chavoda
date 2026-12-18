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
