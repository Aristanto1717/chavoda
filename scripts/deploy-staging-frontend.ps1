param(
  [Parameter(Mandatory = $true)][string]$FrontendDirectory,
  [Parameter(Mandatory = $true)][string]$BackendStagingUrl,
  [Parameter(Mandatory = $false)][string]$ProjectName = "pitalk-staging"
)

$ErrorActionPreference = "Stop"
$root = Resolve-Path (Join-Path $PSScriptRoot "..")
$frontend = if ([System.IO.Path]::IsPathRooted($FrontendDirectory)) { $FrontendDirectory } else { Join-Path $root $FrontendDirectory }

Push-Location $frontend
try {
  npx.cmd vercel link --yes --project $ProjectName

  npx.cmd vercel env add NEXT_PUBLIC_BACKEND_URL preview $BackendStagingUrl
  npx.cmd vercel env add NEXT_PUBLIC_FIREBASE_PROJECT_ID preview pitalk-9eb51
  npx.cmd vercel env add NEXT_PUBLIC_RECAPTCHA_SITE_KEY preview ""

  npx.cmd vercel --preview
} finally {
  Pop-Location
}
