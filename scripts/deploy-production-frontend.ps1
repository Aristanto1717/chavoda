param(
  [Parameter(Mandatory = $true)][string]$FrontendDirectory,
  [Parameter(Mandatory = $true)][string]$ProductionBackendUrl,
  [Parameter(Mandatory = $false)][string]$ProjectName = "pitalk-production"
)

$ErrorActionPreference = "Stop"
$root = Resolve-Path (Join-Path $PSScriptRoot "..")
$frontend = if ([System.IO.Path]::IsPathRooted($FrontendDirectory)) { $FrontendDirectory } else { Join-Path $root $FrontendDirectory }

Push-Location $frontend
try {
  Write-Host "Run only after go-live checklist approval."
  npx.cmd vercel link --yes --project $ProjectName

  npx.cmd vercel env add NEXT_PUBLIC_BACKEND_URL production $ProductionBackendUrl
  npx.cmd vercel env add NEXT_PUBLIC_FIREBASE_PROJECT_ID production pitalk-9eb51
  npx.cmd vercel env add NEXT_PUBLIC_RECAPTCHA_SITE_KEY production ""

  npx.cmd vercel --prod
} finally {
  Pop-Location
}
