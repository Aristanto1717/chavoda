param(
    [Parameter(Mandatory = $true)]
    [string]$IdToken,

    [Parameter(Mandatory = $true)]
    [string]$UserId,

    [ValidateSet("gift_credit", "pi_asset", "reward")]
    [Parameter(Mandatory = $true)]
    [string]$Type,

    [ValidateSet("credit", "debit")]
    [Parameter(Mandatory = $true)]
    [string]$Direction,

    [Parameter(Mandatory = $true)]
    [object]$Amount,

    [Parameter(Mandatory = $true)]
    [string]$IdempotencyKey
)

$ErrorActionPreference = "Stop"
$token = $IdToken.Trim()
$tokenParts = $token.Split(".")
if ($token.Length -le 100 -or $tokenParts.Count -ne 3 -or @($tokenParts | Where-Object { [string]::IsNullOrWhiteSpace($_) }).Count -gt 0) {
    Write-Host "ID token tidak valid. Harus JWT tiga bagian dengan panjang lebih dari 100 karakter."
    exit 1
}

$body = @{
    userId = $UserId
    type = $Type
    direction = $Direction
    amount = $Amount
    idempotencyKey = $IdempotencyKey
} | ConvertTo-Json -Compress

$headers = @{ Authorization = "Bearer $token" }

try {
    $response = Invoke-WebRequest `
        -Uri "http://localhost:8080/api/wallet/ledger" `
        -Method Post `
        -Headers $headers `
        -ContentType "application/json" `
        -Body $body

    Write-Host "HTTP status: $($response.StatusCode)"
    Write-Host "Body: $($response.Content)"
}
catch {
    $webResponse = $_.Exception.Response

    if ($null -ne $webResponse) {
        $statusCode = [int]$webResponse.StatusCode
        $stream = $webResponse.GetResponseStream()
        $reader = New-Object System.IO.StreamReader($stream)
        $bodyText = $reader.ReadToEnd()

        Write-Host "HTTP status: $statusCode"
        Write-Host "Body: $bodyText"
    }
    else {
        Write-Host "HTTP status: 0"
        Write-Host "Body: $($_.Exception.Message)"
    }
}
