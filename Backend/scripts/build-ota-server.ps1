param(
  [string]$Output = ""
)

$ErrorActionPreference = "Stop"

$repoRoot = Resolve-Path (Join-Path $PSScriptRoot "..")
if (-not $Output) {
  $Output = Join-Path $repoRoot "bin\ota-server.exe"
}

$outputDir = Split-Path -Parent $Output
if ($outputDir -and -not (Test-Path $outputDir)) {
  New-Item -ItemType Directory -Force -Path $outputDir | Out-Null
}

Push-Location $repoRoot
try {
  Write-Host "[OTA] Building binary -> $Output"
  go build -o $Output ./cmd/ota-server
  if ($LASTEXITCODE -ne 0) {
    exit $LASTEXITCODE
  }
  Write-Host "[OTA] Build done."
} finally {
  Pop-Location
}
