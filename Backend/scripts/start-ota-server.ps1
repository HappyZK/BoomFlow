param(
  [string]$HttpAddr = ":8080",
  [string]$PublicBaseUrl = "http://127.0.0.1:8080",
  [string]$DownloadBaseUrl = "",
  [string]$DataDir = "",
  [string]$AdminToken = "",
  [int64]$ChunkSize = 4194304,
  [int64]$MaxUploadSize = 2147483648,
  [switch]$UseBinary
)

$ErrorActionPreference = "Stop"

$repoRoot = Resolve-Path (Join-Path $PSScriptRoot "..")
if (-not $DataDir) {
  $DataDir = Join-Path $repoRoot "data\ota"
}

if (-not $AdminToken) {
  $AdminToken = [string]$env:OTA_ADMIN_TOKEN
}
if (-not $AdminToken) {
  throw "OTA admin token is required. Provide -AdminToken or set OTA_ADMIN_TOKEN."
}

if (-not (Test-Path $DataDir)) {
  New-Item -ItemType Directory -Force -Path $DataDir | Out-Null
}

if (-not $DownloadBaseUrl) {
  $DownloadBaseUrl = [string]$env:OTA_DOWNLOAD_BASE_URL
}

$env:OTA_HTTP_ADDR = $HttpAddr
$env:OTA_PUBLIC_BASE_URL = $PublicBaseUrl
$env:OTA_DOWNLOAD_BASE_URL = $DownloadBaseUrl
$env:OTA_DATA_DIR = $DataDir
$env:OTA_ADMIN_TOKEN = $AdminToken
$env:OTA_CHUNK_SIZE = "$ChunkSize"
$env:OTA_MAX_UPLOAD_SIZE = "$MaxUploadSize"

Write-Host "[OTA] HTTP_ADDR         = $env:OTA_HTTP_ADDR"
Write-Host "[OTA] PUBLIC_BASE_URL   = $env:OTA_PUBLIC_BASE_URL"
if ($DownloadBaseUrl) {
  Write-Host "[OTA] DOWNLOAD_BASE_URL = $env:OTA_DOWNLOAD_BASE_URL"
}
Write-Host "[OTA] DATA_DIR          = $env:OTA_DATA_DIR"
Write-Host "[OTA] CHUNK_SIZE        = $env:OTA_CHUNK_SIZE"
Write-Host "[OTA] MAX_UPLOAD_SIZE   = $env:OTA_MAX_UPLOAD_SIZE"

$binaryPath = Join-Path $repoRoot "bin\ota-server.exe"
if ($UseBinary -and (Test-Path $binaryPath)) {
  Write-Host "[OTA] Starting compiled binary: $binaryPath"
  & $binaryPath
  exit $LASTEXITCODE
}

Write-Host "[OTA] Starting with go run ./cmd/ota-server"
Push-Location $repoRoot
try {
  go run ./cmd/ota-server
  exit $LASTEXITCODE
} finally {
  Pop-Location
}
