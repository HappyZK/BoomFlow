# Resource OTA Local Testing

Installer-package OTA has been removed. For local testing, use the resource hot-update guide instead:

- `Frontend/docs/resource-ota.md`

Quick start from `Frontend/`:

```powershell
$env:BOOMSKILL_RESOURCE_OTA_ADMIN_TOKEN = "boomskill-local-dev"
npm run publish:resource-ota:local

npm run dev:electron:resource-ota-local
```
