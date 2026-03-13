# Resource Hot Update

This project keeps Electron for the desktop shell, and uses resource hot update as the only OTA channel for:

- `dist/` renderer assets
- `Cadence/` bridge / SKILL resources

The goal is to avoid shipping the full Electron runtime for every update.

## How it works

1. Build a resource snapshot from `dist/` and `../Cadence/`
2. Generate `resource-manifest.json`
3. Flatten files into OTA-safe artifact names
4. Publish them through the `/ota/{channel}/{platform}/{arch}` backend
5. Electron downloads only changed files and stores them under the user data directory
6. Downloaded resources are applied on next launch by default

## Build artifacts

Run from `Frontend/`:

```bash
npm run build:resource-ota
```

Artifacts are written to:

```text
Frontend/dist-resource-ota/
```

Important files:

- `latest.yml`
- `resource-manifest.json`
- flattened resource artifacts like `res-<hash>-<name>`

## Publish

Production:

```bash
npm run publish:resource-ota
```

Local OTA server:

```bash
npm run publish:resource-ota:local
```

Local Electron smoke test:

```bash
npm run dev:electron:resource-ota-local
```

Auto-check / auto-download smoke test:

```bash
npm run dev:electron:resource-ota-local:auto
```

The resource hot-update channel defaults to:

- `channel`: `stable`
- `platform`: `resources-win32`
- `arch`: current `process.arch`

## Runtime env vars

- `BOOMSKILL_RESOURCE_OTA_BASE_URL`
- `BOOMSKILL_RESOURCE_OTA_FEED_URL`
- `BOOMSKILL_RESOURCE_OTA_CHANNEL`
- `BOOMSKILL_RESOURCE_OTA_PLATFORM`
- `BOOMSKILL_RESOURCE_OTA_ARCH`
- `BOOMSKILL_RESOURCE_OTA_AUTO_CHECK_ON_START`
- `BOOMSKILL_RESOURCE_OTA_AUTO_DOWNLOAD`
- `BOOMSKILL_RESOURCE_OTA_AUTO_APPLY_ON_NEXT_START`
- `BOOMSKILL_RESOURCE_OTA_FORCE_DEV_UPDATE`

## Notes

- Installer OTA support has been removed from the desktop app.
- Cached resource overrides are cleared automatically when the packaged app version changes.
