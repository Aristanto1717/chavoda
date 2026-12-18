param(
  [string]$ProjectId = "pitalk-9eb51"
)

$ErrorActionPreference = "Stop"
$root = Resolve-Path (Join-Path $PSScriptRoot "..")
Push-Location $root
try {
  npx.cmd firebase-tools deploy --only firestore:rules,firestore:indexes --project $ProjectId
} finally {
  Pop-Location
}
