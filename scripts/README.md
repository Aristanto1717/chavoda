# Chavoda Phase 1 ledger tests

## Verify live ledger without clipboard scripts

The Node verifier uses built-in `fetch` and requires no additional package. Start the backend at `http://localhost:8080`, ensure the testing user's `users/{uid}.role` is temporarily set to `admin`, and retrieve a fresh ID token in the signed-in browser's DevTools Console:

```javascript
await auth.currentUser.getIdToken()
```

Pass the token through an environment variable or a command-line argument, and provide the target Firebase UID:

```powershell
$env:TEST_ID_TOKEN = Read-Host "Paste Firebase ID token"
node scripts/verify-live-ledger.mjs --uid "<FIREBASE_UID>"
```

Alternatively:

```powershell
node scripts/verify-live-ledger.mjs --token "<ID_TOKEN>" --uid "<FIREBASE_UID>"
```

The script validates JWT shape, never prints the token, and sequentially sends replay `test-001`, debit `9999` (`test-002`), and PI asset credit `1.234567` (`test-pi-001`). It prints HTTP status and a safe response summary for each request. Expected results: replay returns HTTP `200` with `duplicated: true`; debit returns `409`; PI asset returns `200`. Confirm resulting wallet values in Firestore Console at `wallets/{uid}`. Tokens expire; obtain a fresh token if a request returns `401`. Restore the account's role after testing.

## Existing PowerShell clipboard sequence

1. Copy a fresh ID token from DevTools Console to the clipboard.
2. Run from the project root:

    ```powershell
    powershell -ExecutionPolicy Bypass -File scripts/run-remaining-tests.ps1 -UserId "<FIREBASE_UID>"
    ```

    The script validates JWT structure, does not print the complete token, and reports status/body for each scenario. Use `-DebugHttp` for URL, method, and a redacted Authorization header.

## Single manual ledger request

Use `test-ledger.ps1` for an individual request. It requires `-IdToken`, `-UserId`, `-Type`, `-Direction`, `-Amount`, and `-IdempotencyKey`; it validates JWT structure and does not print the token.

```powershell
powershell -ExecutionPolicy Bypass -File scripts/test-ledger.ps1 `
  -IdToken "<ID_TOKEN>" `
  -UserId "<FIREBASE_UID>" `
  -Type gift_credit `
  -Direction credit `
  -Amount 100 `
  -IdempotencyKey "manual-credit-001"
```
