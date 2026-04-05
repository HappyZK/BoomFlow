# Desktop OTA

BoomFlow no longer uses Electron-style resource hot update as the primary OTA path.

The desktop app now updates through signed Tauri bundles:

- Feed template: `/ota/stable/{target}/{arch}/{currentVersion}`
- Dynamic response: `version`, `url`, `signature`, optional `notes`, optional `pub_date`
- Download behavior: auto-check on startup, auto-download in background
- Apply behavior: user confirms with `Apply & Restart`

## Local build

Run from `Frontend/`:

```bash
npm run build:desktop
```

If you keep the local updater private key at `Frontend/.tauri-updater/boomflow-updater.key`, you can also use:

```bash
npm run build:desktop:signed
```

To produce updater artifacts locally, set one of:

- `TAURI_SIGNING_PRIVATE_KEY`
- `TAURI_SIGNING_PRIVATE_KEY_PATH`

Optional:

- `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`

## Local publish

```bash
npm run publish:desktop-ota -- --channel stable --platform windows --arch x86_64
```

Environment variables accepted by the publish script:

- `BOOMFLOW_OTA_SERVER_URL`
- `BOOMFLOW_OTA_ADMIN_TOKEN`
- `BOOMFLOW_TAURI_OTA_ARTIFACT_DIR`
- `BOOMFLOW_TAURI_OTA_CHANNEL`
- `BOOMFLOW_TAURI_OTA_PLATFORM`
- `BOOMFLOW_TAURI_OTA_ARCH`
- `BOOMFLOW_TAURI_OTA_VERSION`
- `BOOMFLOW_TAURI_OTA_NOTES`

Legacy `BOOMFLOW_RESOURCE_OTA_SERVER_URL` and `BOOMFLOW_RESOURCE_OTA_ADMIN_TOKEN` are still accepted as fallbacks for the publish script.

## Artifact notes

- The publish script auto-detects the signed updater pair in the bundle directory.
- It prefers `.nsis.zip` / `.msi.zip` when present.
- In the current Windows NSIS setup of this repo, `tauri build` emits `*-setup.exe` and `*-setup.exe.sig`, and that pair is also supported.
