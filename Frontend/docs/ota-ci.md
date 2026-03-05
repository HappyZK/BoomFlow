# OTA CI Publish

This repository includes one-click OTA publish workflow:

- `.github/workflows/publish-ota.yml`

## Required GitHub Secrets

- `BOOMSKILL_OTA_BASE_URL`
  - Example: `https://updates.example.com`
- `BOOMSKILL_OTA_SERVER_URL`
  - Example: `https://updates.example.com`
- `BOOMSKILL_OTA_ADMIN_TOKEN`
  - Must match backend `OTA_ADMIN_TOKEN`

## Trigger

Use **Actions -> Publish OTA -> Run workflow**.

Inputs:

- `channel` (default `stable`)
- `platform` (default `win32`)
- `arch` (default `x64`)

The workflow will:

1. Build `nsis-web` artifacts with `npm run build:electron:ota`
2. Upload and publish via `npm run publish:ota`
