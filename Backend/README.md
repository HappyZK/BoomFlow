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

## Build binary

The current repo does not ship `Backend/scripts/build-ota-server.ps1` or `Backend/scripts/start-ota-server.ps1`.

Build the binary directly instead:

```bash
cd Backend
CGO_ENABLED=0 go build -o ./ota-server ./cmd/ota-server
```

Run the built binary:

```bash
OTA_HTTP_ADDR=:8080 \
OTA_PUBLIC_BASE_URL=https://updates.example.com \
OTA_DOWNLOAD_BASE_URL=https://updates.example.com \
OTA_DATA_DIR=./data/ota \
OTA_ADMIN_TOKEN=your-token \
./ota-server
```

For a production setup behind 1Panel, it is recommended to:

- run this binary on `127.0.0.1:8080`
- terminate HTTPS in 1Panel
- expose the service through a 1Panel reverse proxy site
- keep `OTA_PUBLIC_BASE_URL` and `OTA_DOWNLOAD_BASE_URL` on the public HTTPS origin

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
