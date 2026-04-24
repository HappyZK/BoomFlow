# Tauri OTA CI

BoomFlow desktop OTA now uses the official Tauri updater with signed Windows bundles.

- Gitea workflow: `.gitea/workflows/publish-ota.yml`
- Build command: `npm run build:desktop`
- Publish command: `npm run publish:desktop-ota`

## Required Gitea Actions secrets

- `BOOMFLOW_RESOURCE_OTA_SERVER_URL`
- `BOOMFLOW_RESOURCE_OTA_ADMIN_TOKEN`
- `TAURI_SIGNING_PRIVATE_KEY`
- `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` (optional if the private key has no password)

The workflow runs:

1. `npm ci`
2. `npm run build:desktop`
3. `npm run publish:desktop-ota -- --channel <workflow channel> --platform windows --arch x86_64`

## Notes

- The Gitea workflow assumes the Windows runner already has Node.js 20, npm, Rust, Cargo, and the Tauri Windows build prerequisites installed.
- If your Gitea runner label is not `windows-latest`, update `runs-on` in `.gitea/workflows/publish-ota.yml`.
- The checkout step uses `https://gitea.com/actions/checkout@v4`; mirror it to your own Gitea instance if the runner cannot access external actions.
- The workflow injects `BOOMFLOW_RESOURCE_OTA_CHANNEL`, so the built client checks the same channel that is published.
- The client reads the default updater public key from `src-tauri/tauri.conf.json` at build time and can still be overridden with `BOOMFLOW_TAURI_UPDATER_PUBKEY`.
- In this repo's current NSIS setup, the produced updater pair is `*-setup.exe` and `*-setup.exe.sig`.
- The backend returns `204 No Content` when the current desktop version is already latest.
