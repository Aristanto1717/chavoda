param(
  [Parameter(Mandatory = $true)][string]$ProjectId,
  [Parameter(Mandatory = $true)][string]$Region,
  [Parameter(Mandatory = $true)][string]$Repository,
  [Parameter(Mandatory = $true)][string]$Service,
  [Parameter(Mandatory = $true)][string]$CorsOrigin,
  [string]$ImageTag = "latest"
)

$ErrorActionPreference = "Stop"
$root = Resolve-Path (Join-Path $PSScriptRoot "..")
$image = "$Region-docker.pkg.dev/$ProjectId/$Repository/pitalk-backend:$ImageTag"

Push-Location $root
try {
  gcloud builds submit --project $ProjectId --tag $image backend
  gcloud run deploy $Service `
    --project $ProjectId `
    --region $Region `
    --image $image `
    --platform managed `
    --allow-unauthenticated `
    --port 8080 `
    --set-env-vars "CORS_ORIGIN=$CorsOrigin,FEATURE_PI_ENABLED=false,FEATURE_LIVEKIT_ENABLED=false,FEATURE_NOTIFICATIONS_ENABLED=true" `
    --set-secrets "GOOGLE_APPLICATION_CREDENTIALS_JSON=pitalk-firebase-admin:latest"
} finally {
  Pop-Location
}
