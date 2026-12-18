$ErrorActionPreference = "Stop"

$token = (Get-Clipboard -Raw).Trim()
if (-not $token) {
    throw "Clipboard kosong. Klik Copy ID Token di dashboard lalu jalankan skrip ini lagi."
}

function Get-JwtUserId {
    param([string]$Jwt)

    $parts = $Jwt.Split(".")
    if ($parts.Count -lt 2) {
        throw "Token di clipboard bukan JWT Firebase yang valid."
    }

    $payload = $parts[1].Replace('-', '+').Replace('_', '/')
    switch ($payload.Length % 4) {
        2 { $payload += "==" }
        3 { $payload += "=" }
        1 { throw "Format payload JWT tidak valid." }
    }

    $bytes = [Convert]::FromBase64String($payload)
    $json = [Text.Encoding]::UTF8.GetString($bytes) | ConvertFrom-Json
    return [string]$json.user_id
}

function Get-WalletState {
    param([string]$Token)

    try {
        return Invoke-RestMethod `
            -Uri "http://localhost:8080/api/wallet/me" `
            -Method Get `
            -Headers @{ Authorization = "Bearer $Token" }
    }
    catch {
        Write-Host "Wallet GET gagal: $($_.Exception.Message)"
        return $null
    }
}

function Invoke-LedgerTest {
    param(
        [string]$Label,
        [string]$Token,
        [string]$UserId,
        [string]$Type,
        [string]$Direction,
        [object]$Amount,
        [string]$IdempotencyKey
    )

    Write-Host "`n=== $Label ==="

    $body = @{
        userId = $UserId
        type = $Type
        direction = $Direction
        amount = $Amount
        idempotencyKey = $IdempotencyKey
    } | ConvertTo-Json -Compress

    try {
        $response = Invoke-WebRequest `
            -Uri "http://localhost:8080/api/wallet/ledger" `
            -Method Post `
            -Headers @{ Authorization = "Bearer $Token" } `
            -ContentType "application/json" `
            -Body $body

        Write-Host "HTTP status: $($response.StatusCode)"
        Write-Host "Body: $($response.Content)"
    }
    catch {
        $webResponse = $_.Exception.Response
        if ($null -ne $webResponse) {
            $statusCode = [int]$webResponse.StatusCode
            $reader = New-Object System.IO.StreamReader($webResponse.GetResponseStream())
            $bodyText = $reader.ReadToEnd()
            Write-Host "HTTP status: $statusCode"
            Write-Host "Body: $bodyText"

            if ($statusCode -eq 401) {
                Write-Host "Token kedaluwarsa/tidak valid. Klik Copy ID Token lagi lalu jalankan skrip ini ulang."
            }
        }
        else {
            Write-Host "HTTP status: 0"
            Write-Host "Body: $($_.Exception.Message)"
        }
    }

    Write-Host "Cek manual Firestore: wallets/$UserId"
}

try {
    $userId = Get-JwtUserId -Jwt $token
}
catch {
    throw $_.Exception.Message
}

if (-not $userId) {
    throw "user_id tidak ditemukan dalam ID token."
}

Write-Host "Firebase UID: $userId"
Write-Host "ID token berlaku sekitar 1 jam. Jika HTTP 401 muncul, klik Copy ID Token lagi."

$before = Get-WalletState -Token $token
if ($before) {
    Write-Host "Saldo sebelum pengujian: giftCredit=$($before.giftCredit), piAsset=$($before.piAsset), withdrawableReward=$($before.withdrawableReward)"
}

Invoke-LedgerTest -Label "Replay test-001" -Token $token -UserId $userId -Type "gift_credit" -Direction "credit" -Amount 100 -IdempotencyKey "test-001"

Invoke-LedgerTest -Label "Debit gagal 9999" -Token $token -UserId $userId -Type "gift_credit" -Direction "debit" -Amount 9999 -IdempotencyKey "test-002"

Invoke-LedgerTest -Label "PI asset credit 1.234567" -Token $token -UserId $userId -Type "pi_asset" -Direction "credit" -Amount "1.234567" -IdempotencyKey "test-pi-001"

$after = Get-WalletState -Token $token
if ($after) {
    Write-Host "`nSaldo setelah pengujian: giftCredit=$($after.giftCredit), piAsset=$($after.piAsset), withdrawableReward=$($after.withdrawableReward)"
}

Write-Host "`nHasil replay test-001: giftCredit harus tetap 100."
Write-Host "Hasil debit test-002: HTTP 409 dan giftCredit tidak berubah."
Write-Host "Hasil PI asset test-pi-001: piAsset harus menjadi 1.234567."
