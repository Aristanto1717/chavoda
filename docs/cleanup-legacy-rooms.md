# Cleanup legacy voice rooms

The cleanup script only queries and deletes documents under `voice_rooms`. It never accesses the Party Room `rooms` collection.

Legacy candidates are `voice_rooms` documents missing `seatCount` or `seats`, or with `seatCount` below 10. Use `--before YYYY-MM-DD` to further restrict candidates to documents with a `createdAt` earlier than midnight UTC on that date; documents without a valid `createdAt` are excluded when this filter is used.

## Dry-run

Run from the repository root. The default mode lists candidate document ID, name, creation date, and top-level field count without changing Firestore:

```powershell
$env:GOOGLE_APPLICATION_CREDENTIALS = "backend/serviceAccountKey.json"
node scripts/cleanup-legacy-voice-rooms.mjs
```

Optionally restrict the preview by age:

```powershell
node scripts/cleanup-legacy-voice-rooms.mjs --before 2026-01-01
```

Exclude a room by its exact name or document ID. Exclusion flags can be repeated; they apply in dry-run and confirm mode:

```powershell
node scripts/cleanup-legacy-voice-rooms.mjs --exclude-name "Random Match"
node scripts/cleanup-legacy-voice-rooms.mjs --exclude-id "pQPN5loIInMi9CTaMUOJ"
```

The output reports how many legacy rooms were excluded and how many remain eligible for deletion. Apply the same exclusion flags when running with `--confirm`.

## Backup and delete

Review the complete dry-run output first. Back up Firestore before deletion:

```powershell
node scripts/backup-firestore.mjs
```

Then run the same criteria with `--confirm`:

```powershell
node scripts/cleanup-legacy-voice-rooms.mjs --confirm
```

Add the same `--before` date used during review if you used one. Confirm mode recursively deletes each matched `voice_rooms/{id}` document and its subcollections, including members or chat data if present. It is idempotent: rerunning after successful deletion finds no deleted documents.

**Warning:** Random Match also uses `voice_rooms`. Deleting a room can interrupt an active or previously matched session. Use an appropriate `--before` date and inspect the dry-run list carefully before confirming.

## Verify

After cleanup, query the legacy collection and confirm the expected result:

```powershell
node --input-type=module -e 'import { createRequire } from "node:module"; import path from "node:path"; const require = createRequire(import.meta.url); const admin = require(path.resolve(process.cwd(), "backend/node_modules/firebase-admin")); admin.initializeApp({ credential: admin.credential.applicationDefault(), projectId: "pitalk-9eb51" }); const snapshot = await admin.firestore().collection("voice_rooms").get(); console.log(`voice_rooms remaining: ${snapshot.size}`); await admin.app().delete();'
```

The collection should be empty only if all its documents were included in the reviewed cleanup criteria. Party Rooms in `rooms` are unaffected.
