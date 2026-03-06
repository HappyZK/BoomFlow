# OTA CI 发布

本仓库已经接入一键 OTA 发布工作流：

- `.github/workflows/publish-ota.yml`

如果要做本地端到端联调，请查看：

- `Frontend/docs/ota-local.md`

## 必需的 GitHub Secrets

- `BOOMSKILL_OTA_BASE_URL`
  - 示例：`https://updates.example.com`
- `BOOMSKILL_OTA_SERVER_URL`
  - 示例：`https://updates.example.com`
- `BOOMSKILL_OTA_ADMIN_TOKEN`
  - 必须与后端 `OTA_ADMIN_TOKEN` 保持一致

## 触发方式

在 GitHub 中进入 **Actions -> Publish OTA -> Run workflow**。

可填写的输入参数：

- `channel`，默认 `stable`
- `platform`，默认 `win32`
- `arch`，默认 `x64`

工作流会执行：

1. 通过 `npm run build:electron:ota` 构建 `nsis-web` OTA 产物
2. 通过 `npm run publish:ota` 上传并发布 OTA 版本
