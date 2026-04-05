# Tauri OTA CI

BoomFlow desktop OTA now uses the official Tauri updater with signed Windows bundles.

- Workflow: `.github/workflows/publish-ota.yml`
- Build command: `npm run build:desktop`
- Publish command: `npm run publish:desktop-ota`

## Required GitHub secrets

- `BOOMFLOW_RESOURCE_OTA_SERVER_URL`
- `BOOMFLOW_RESOURCE_OTA_ADMIN_TOKEN`
- `TAURI_SIGNING_PRIVATE_KEY`
- `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` (optional if the private key has no password)

The workflow runs:

1. `npm ci`
2. `npm run build:desktop`
3. `npm run publish:desktop-ota -- --channel stable --platform windows --arch x86_64`

## Notes

- The updater feed is `stable` only in OTA v1.
- The client embeds the updater public key and signs the Windows updater artifact emitted by `tauri build`.
- In this repo's current NSIS setup, the produced updater pair is `*-setup.exe` and `*-setup.exe.sig`.
- The backend returns `204 No Content` when the current desktop version is already latest.
