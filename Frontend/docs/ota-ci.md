# Tauri OTA CI（GitHub Actions 默认 + 私有 Gitea 可选）

BoomFlow Desktop 使用 Tauri v2 官方 updater 与签名 Windows NSIS 安装包。

## 1. 默认方式：GitHub Actions 发布到 GitHub Releases

- Workflow: `.github/workflows/release.yml`
- Build command: `npm run build:desktop`（开源构建：打包明文 `Cadence/` + 零依赖原生 Go 桥接 `boomflow_bridge_server.exe`，无需安装 Cadence）
- Manifest generator: `node scripts/generate-github-latest-json.cjs`

### 需配置的 GitHub Actions Secrets / Variables

- Secret `TAURI_SIGNING_PRIVATE_KEY`：Tauri minisign 私钥内容（未配置时仍会构建并上传安装包，仅跳过 `.sig` 与 `latest.json`）
- Secret `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`：私钥密码（无密码可留空）
- Variable `BOOMFLOW_TAURI_UPDATER_PUBKEY`（可选）：覆盖 `src-tauri/tauri.conf.json` 中的默认公钥

触发方式：推送 `v*` 标签（如 `git tag v0.1.15 && git push origin v0.1.15`）或在 GitHub Actions 页面手动触发 `workflow_dispatch`。

---

## 2. 私有部署方式：Gitea Actions + 自托管 OTA 服务

如果你在自有服务器部署了 `Backend/` Go OTA 后端与 Gitea Runner，可继续使用 `.gitea/workflows/publish-ota.yml`：

- Build command: `npm run build:desktop`（明文开源包）或 `npm run build:desktop:protected`（加密包，需要 Runner 安装 Cadence `cnskill.exe` 与配置加密密码）
- Publish command: `npm run publish:desktop-ota`

### 需配置的 Gitea Actions Secrets

- `BOOMFLOW_RESOURCE_OTA_SERVER_URL`（同时建议设为客户端构建时的 `BOOMFLOW_RESOURCE_OTA_BASE_URL`）
- `BOOMFLOW_RESOURCE_OTA_ADMIN_TOKEN`
- `TAURI_SIGNING_PRIVATE_KEY`
- `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`（可选）

### 注意事项

- Windows 构建 Runner 需要安装 Node.js 20+、Rust/Cargo、Go 1.21+（用于编译 `Native/cadence_bridge_server`）。
- 若使用 NSIS 打包，签名产物为 `*-setup.exe` 与 `*-setup.exe.sig`。
- 自托管后端在当前版本已是最新时返回 `204 No Content`。
