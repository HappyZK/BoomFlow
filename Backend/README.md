# BoomFlow OTA Backend (Go)

## Environment variables

- `OTA_HTTP_ADDR` (default `:8080`)
- `OTA_PUBLIC_BASE_URL` (default `http://localhost:8080`)
- `OTA_DOWNLOAD_BASE_URL` (optional, used for artifact URLs in `latest.yml` and Tauri updater JSON)
- `OTA_DATA_DIR` (default `./data/ota`)
- `OTA_ADMIN_TOKEN` (required)
- `OTA_CHUNK_SIZE` (default `4194304`)
- `OTA_MAX_UPLOAD_SIZE` (default `2147483648`)

## Run

```bash
cd Backend
go run ./cmd/ota-server
```

## Windows scripts

Build executable:

```powershell
./scripts/build-ota-server.ps1
```

Start server (using `go run` by default):

```powershell
./scripts/start-ota-server.ps1 -AdminToken "your-token" -PublicBaseUrl "https://updates.example.com"
```

Start server using compiled binary:

```powershell
./scripts/start-ota-server.ps1 -UseBinary -AdminToken "your-token" -PublicBaseUrl "https://updates.example.com"
```

## APIs

Admin APIs require header:

```text
Authorization: Bearer <OTA_ADMIN_TOKEN>
```

- `POST /api/admin/uploads/init`
- `PUT /api/admin/uploads/{uploadId}`
- `POST /api/admin/uploads/{uploadId}/complete`
- `POST /api/admin/releases/publish`

Public APIs:

- `GET /api/public/releases/latest?channel=stable&platform=win32&arch=x64`
- `GET /ota/stable/win32/x64/latest.yml`
- `GET /ota/stable/win32/x64/{artifact}`
- `GET /ota/stable/windows/x86_64/{currentVersion}` for Tauri dynamic updater JSON or `204 No Content`
