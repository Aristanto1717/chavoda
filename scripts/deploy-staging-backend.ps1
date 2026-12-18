param(
  [Parameter(Mandatory = $true)][string]$ProjectId,
  [Parameter(Mandatory = $true)][string]$Region,
  [Parameter(Mandatory = $true)][string]$Repository,
  [Parameter(Mandatory = $true)][string]$StagingCorsOrigin,
  [string]$Service = "pitalk-backend-staging",
  [string]$SecretName = "pitalk-firebase-admin-staging",
  [string]$LivekitUrl = "",
  [string]$LivekitApiKeySecret = "pitalk-livekit-api-key-staging",
  [string]$LivekitApiSecretSecret = "pitalk-livekit-api-secret-staging",
  [string]$PiApiKeySecret = "pitalk-pi-api-key-staging",
  [string]$PiPrivateSeedSecret = "pitalk-pi-wallet-seed-staging",
  [string]$PiApiBaseUrl = "",
  [string]$ImageTag = "staging-$(Get-Date -Format 'yyyyMMdd-HHmmss')"
)

$ErrorActionPreference = "Stop"
$root = Resolve-Path (Join-Path $PSScriptRoot "..")
$image = "$Region-docker.pkg.dev/$ProjectId/$Repository/pitalk-backend:$ImageTag"

Push-Location $root
try {
  Write-Host "Building staging image: $image"
  gcloud builds submit --project $ProjectId --tag $image backend

  gcloud run deploy $Service `
    --project $ProjectId `
    --region $Region `
    --image $image `
    --platform managed `
    --allow-unauthenticated `
    --port 8080 `
    --set-env-vars "PORT=8080,CORS_ORIGIN=$StagingCorsOrigin,APP_CHECK_ENFORCE=false,FEATURE_PI_ENABLED=true,FEATURE_LIVEKIT_ENABLED=true,FEATURE_NOTIFICATIONS_ENABLED=true,LIVEKIT_URL=$LivekitUrl,PI_API_BASE_URL=$PiApiBaseUrl" `
    --set-secrets "GOOGLE_APPLICATION_CREDENTIALS_JSON=$SecretName:latest,LIVEKIT_API_KEY=$LivekitApiKeySecret:latest,LIVEKIT_API_SECRET=$LivekitApiSecretSecret:latest,PI_API_KEY=$PiApiKeySecret:latest,PI_WALLET_PRIVATE_SEED=$PiPrivateSeedSecret:latest"

  $url = gcloud run services describe $Service `
    --project $ProjectId `
    --region $Region `
    --format "value(status.url)"
  Write-Host "STAGING_BACKEND_URL=$url"
} finally {
  Pop-Location
}
