param(
    [Parameter(Mandatory = $true)]
    [string]$UserId,

    [Parameter(Mandatory = $false)]
    [switch]$DebugHttp
)

$ErrorActionPreference = "Stop"

function Test-FirebaseJwt {
    param([string]$Jwt)

    if ([string]::IsNullOrWhiteSpace($Jwt) -or $Jwt.Length -le 100) {
        return $false
    }

    $parts = $Jwt.Split(".")
    if ($parts.Count -ne 3) {
        return $false
    }

    foreach ($part in $parts) {
        if ([string]::IsNullOrWhiteSpace($part)) { return $false }
    }
    return $true
}

function Write-SafeTokenInfo {
    param([string]$Jwt)

    Write-Host "Token length: $($Jwt.Length)"
    Write-Host "Token prefix: $($Jwt.Substring(0, 8))..."
}

$script:token = (Get-Clipboard -Raw).Trim()
if (-not (Test-FirebaseJwt -Jwt $script:token)) {
    Write-Host "Clipboard tidak berisi JWT valid. Salin token dari DevTools lalu ulangi."
    exit 1
}

function Invoke-RemainingLedgerRequest {
    param(
        [string]$Label,
        [string]$Type,
        [string]$Direction,
        [object]$Amount,
        [string]$IdempotencyKey
    )

    Write-Host "`n=== $Label ==="
    Write-SafeTokenInfo -Jwt $script:token

    $body = @{
        userId = $UserId
        type = $Type
        direction = $Direction
        amount = $Amount
        idempotencyKey = $IdempotencyKey
    } | ConvertTo-Json -Compress

    $uri = "http://localhost:8080/api/wallet/ledger"
    $headers = @{ Authorization = "Bearer $($script:token)" }

    if ($DebugHttp) {
        Write-Host "HTTP debug: URL=$uri"
        Write-Host "HTTP debug: Method=POST"
        Write-Host "HTTP debug: Authorization=Bearer <redacted>"
        Write-Host "HTTP debug: Content-Type=application/json"
    }

    function Invoke-LedgerOnce {
        try {
            $response = Invoke-WebRequest -Uri $uri -Method Post -Headers $headers -ContentType "application/json" -Body $body
            return @{ Status = [int]$response.StatusCode; Body = [string]$response.Content }
        }
        catch {
            $webResponse = $_.Exception.Response
            if ($null -ne $webResponse) {
                $statusCode = [int]$webResponse.StatusCode
                $reader = New-Object System.IO.StreamReader($webResponse.GetResponseStream())
                return @{ Status = $statusCode; Body = [string]$reader.ReadToEnd() }
            }
            return @{ Status = 0; Body = [string]$_.Exception.Message }
        }
    }

    $result = Invoke-LedgerOnce
    if ($result.Status -eq 401) {
        Write-Host "HTTP 401. Salin token baru dari DevTools Console ke clipboard; skrip mencoba sekali lagi."
        $newToken = (Get-Clipboard -Raw).Trim()
        if (Test-FirebaseJwt -Jwt $newToken) {
            $script:token = $newToken
            Write-SafeTokenInfo -Jwt $script:token
            $headers = @{ Authorization = "Bearer $($script:token)" }
            if ($DebugHttp) {
                Write-Host "HTTP debug: URL=$uri"
                Write-Host "HTTP debug: Method=POST"
                Write-Host "HTTP debug: Authorization=Bearer <redacted>"
                Write-Host "HTTP debug: Content-Type=application/json"
            }
            $result = Invoke-LedgerOnce
        }
        else {
            Write-Host "Clipboard tidak berisi JWT valid. Salin token dari DevTools lalu ulangi."
        }
        if ($result.Status -eq 401) {
            Write-Host "PERINGATAN: Token kedaluwarsa/tidak valid. Salin ulang token dari DevTools Console."
        }
    }

    Write-Host "HTTP status: $($result.Status)"
    Write-Host "Body: $($result.Body)"
    Write-Host "Cek manual Firestore Console: wallets/$UserId"
}

Write-Host "Firebase UID: $UserId"
Write-Host "Menjalankan tiga pengujian ledger tersisa..."

Invoke-RemainingLedgerRequest -Label "Replay test-001" -Type "gift_credit" -Direction "credit" -Amount 100 -IdempotencyKey "test-001"
Invoke-RemainingLedgerRequest -Label "Debit gagal 9999" -Type "gift_credit" -Direction "debit" -Amount 9999 -IdempotencyKey "test-002"
Invoke-RemainingLedgerRequest -Label "PI asset credit 1.234567" -Type "pi_asset" -Direction "credit" -Amount "1.234567" -IdempotencyKey "test-pi-001"
