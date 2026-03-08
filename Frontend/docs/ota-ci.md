# Resource OTA CI

Installer-package OTA has been removed. The remaining CI workflow publishes resource hot-update artifacts only.

- Workflow: `.github/workflows/publish-ota.yml`
- Main guide: `Frontend/docs/resource-ota.md`

Required GitHub secrets:

- `BOOMSKILL_RESOURCE_OTA_SERVER_URL`
- `BOOMSKILL_RESOURCE_OTA_ADMIN_TOKEN`

The workflow runs:

1. `npm run build:resource-ota`
2. `npm run publish:resource-ota`
