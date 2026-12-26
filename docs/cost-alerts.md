# Chavoda Cost and Quota Alerts

## Spark free tier

The `pitalk-9eb51` project may currently use Spark. Firestore Spark quotas include:

- 50,000 document reads per day
- 20,000 document writes per day
- 20,000 document deletes per day

Monitor usage in Firebase Console:

1. Open Project settings.
2. Open Usage and billing or Firestore Usage.
3. Review reads, writes, deletes, storage, and requests by day.

Quota exhaustion may limit writes or reads until the next quota period. Avoid polling-heavy clients and unbounded queries.

## Blaze budget alerts

Budget alerts require a Blaze billing account:

1. Open Google Cloud Console > Billing > Budgets & alerts.
2. Create a budget for project `pitalk-9eb51`.
3. Set a monthly amount based on an early production estimate.
4. Enable alert thresholds such as 50%, 80%, and 100%.
5. Add an email or Pub/Sub notification channel for the Chavoda operator.

Example alert setup: 50% warning, 80% warning, and 100% critical. Keep an additional alert at an absolute monthly budget near the expected launch cost instead of relying only on percentage thresholds.

A budget alert warns about spending but does not cap usage unless a separate billing control is implemented.

## Abuse prevention

- Enable Firebase App Check after staging validation; keep enforcement staged initially and then verify web, Android, iOS, and backend clients before production enforcement.
- Keep in-memory and gateway rate limits for authentication, financial operations, and profile writes.
- Keep Firestore client writes disabled for financial and audit collections.
- Avoid public loops that repeatedly call `/ready`, `/metrics`, or leaderboard endpoints.
- Monitor `/metrics` `rateLimited429` for abuse spikes and requestTotal growth for capacity planning.

## Usage helper

Run:

```powershell
.\scripts\check-usage.ps1
```

This script prints dashboard locations and recommended thresholds; it does not inspect billing secrets or credentials.
