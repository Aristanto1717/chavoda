param(
  [Parameter(Mandatory = $true)][string]$ProjectId,
  [Parameter(Mandatory = $true)][string]$Region,
  [Parameter(Mandatory = $true)][string]$Repository,
  [Parameter(Mandatory = $true)][string]$ProductionFrontendOrigin,
  [Parameter(Mandatory = $true)][string]$FirebaseAdminSecret,
  [string]$Service = "pitalk-backend-production",
  [string]$ImageTag = "production-latest",
  [int]$MinInstances = 0,
  [int]$MaxInstances = 10
)

$ErrorActionPreference = "Stop"
$root = Resolve-Path (Join-Path $PSScriptRoot "..")
$image = "$Region-docker.pkg.dev/$ProjectId/$Repository/pitalk-backend:$ImageTag"

Push-Location $root
try {
  Write-Host "Production image: $image"
  Write-Host "Run only after go-live checklist approval."

  gcloud builds submit --project $ProjectId --tag $image backend

  gcloud run deploy $Service `
    --project $ProjectId `
    --region $Region `
    --image $image `
    --platform managed `
    --allow-unauthenticated `
    --port 8080 `
    --min-instances $MinInstances `
    --max-instances $MaxInstances `
    --set-env-vars "PORT=8080,CORS_ORIGIN=$ProductionFrontendOrigin,APP_CHECK_ENFORCE=false,FEATURE_PI_ENABLED=false,FEATURE_LIVEKIT_ENABLED=false,FEATURE_NOTIFICATIONS_ENABLED=true" `
    --set-secrets "GOOGLE_APPLICATION_CREDENTIALS_JSON=$FirebaseAdminSecret:latest"

  $url = gcloud run services describe $Service `
    --project $ProjectId `
    --region $Region `
    --format "value(status.url)"
  Write-Host "PRODUCTION_BACKEND_URL=$url"
} finally {
  Pop-Location
}
