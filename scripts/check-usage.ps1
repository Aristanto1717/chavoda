$ErrorActionPreference = "Stop"

Write-Host "Chavoda Firestore usage checks"
Write-Host "1. Open Firebase Console: https://console.firebase.google.com/project/pitalk-9eb51/usage"
Write-Host "2. Review Firestore read/write/delete usage and daily quota."
Write-Host "3. If Blaze is enabled, open Google Cloud Console Billing > Budgets & alerts."
Write-Host "4. Recommended alert thresholds: 50%, 80%, 100% of budget or monthly cost estimate."
Write-Host "Spark limits: 50,000 reads, 20,000 writes, 20,000 deletes per day."
