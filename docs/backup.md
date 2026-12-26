# Chavoda Firestore Backup and Restore

## Manual export

Run the local backup script from the repository root:

```powershell
node scripts/backup-firestore.mjs
```

Set `GOOGLE_APPLICATION_CREDENTIALS` to a local service-account JSON for development, or set `GOOGLE_APPLICATION_CREDENTIALS_JSON` for a secret-backed environment.

The script exports:

- `users`
- `wallets`
- `rewards`
- `ledger`
- `withdrawal_requests`
- `gift_transactions`
- `chat_threads`
- `events`
- `voice_rooms`

Output is stored under `backups/YYYY-MM-DD-HHMMSS-{timestamp}/{collection}.json` so runs do not overwrite one another. Each file contains document IDs and JSON-serialized data. `backups/` is excluded from Git.

## Recommended frequency

Run at least one backup every 24 hours. Until automation exists, use Windows Task Scheduler or a CI cron to invoke `node scripts/backup-firestore.mjs`; retain at least 30 timestamped folders. For production, schedule the script on a trusted server or CI runner with a service account and retain at least 30 daily folders. Backups contain sensitive identity/profile data and must be stored securely with restricted access.

## Restore dry-run

```powershell
node scripts/restore-firestore.mjs --backup=backups/2026-12-18-<timestamp> --dry-run
```

Dry-run counts documents and performs no writes.

## Real restore

Restore is a production disaster-recovery operation and requires explicit confirmation:

```powershell
node scripts/restore-firestore.mjs --backup=backups/2026-12-18-<timestamp> --confirm-production-restore
```

Stop application writers before restore, verify the target project and backup date, and review restored financial records. The script restores the nine exported collections; it does not perform a point-in-time recovery and may overwrite matching document IDs.

## Limitation

This manual JSON export is not Point-in-Time Recovery. It cannot roll back to an exact second and may not preserve every Firestore-native type. For true continuous recovery, later configure managed Firestore backups/PITR on a Blaze plan.
