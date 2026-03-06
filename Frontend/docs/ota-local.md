# 本地 OTA 测试指南

这份文档用于在正式发布到真实更新服务器之前，先在本地完成一轮 BoomSkill OTA 全流程联调与冒烟测试。

## 本次补充内容

- 现在可以通过 `BOOMSKILL_OTA_FORCE_DEV_UPDATE=1` 在开发态启用 OTA。
- 设置页中新增了 OTA 状态面板，并提供以下操作按钮：
  - `Refresh Status`
  - `Check Updates`
  - `Download Update`
  - `Install Update`
- `scripts/run-electron-builder.cjs` 现在支持以下环境变量：
  - `BOOMSKILL_APP_VERSION`
  - `BOOMSKILL_ELECTRON_OUTPUT_DIR`

## 推荐的本地服务端准备方式

在仓库根目录启动后端 OTA 服务：

```powershell
$env:OTA_ADMIN_TOKEN = "boomskill-local-dev"
.\Backend\scripts\start-ota-server.ps1 -AdminToken $env:OTA_ADMIN_TOKEN
```

默认本地服务地址：

- 对外基础地址：`http://127.0.0.1:8080`
- Electron 使用的更新源地址：`http://127.0.0.1:8080/ota/stable/win32/x64`

## 流程 A：最快速的本地冒烟测试

这个流程适合快速验证“检测更新 → 下载更新 → 拉起安装器”整条链路。

### 1. 构建一个更高版本号的 OTA 产物

在 `Frontend/` 目录打开第二个终端：

```powershell
$env:BOOMSKILL_APP_VERSION = "0.0.1"
$env:BOOMSKILL_ELECTRON_OUTPUT_DIR = "dist-electron/local-ota/0.0.1"
npm run build:electron:ota:local
```

### 2. 将产物发布到本地 OTA 服务

```powershell
$env:BOOMSKILL_OTA_ADMIN_TOKEN = "boomskill-local-dev"
$env:BOOMSKILL_OTA_DIST_DIR = "dist-electron/local-ota/0.0.1"
npm run publish:ota:local
```

### 3. 以本地 OTA 测试模式启动 BoomSkill

手动逐步验证模式：

```powershell
npm run dev:electron:ota-local
```

全自动验证模式：

```powershell
npm run dev:electron:ota-local:auto
```

### 4. 验证完整流程

启动应用后，进入 `Settings -> OTA Updater`。

推荐的手动验证顺序：

1. 点击 `Refresh Status`
2. 点击 `Check Updates`
3. 确认检测到了版本 `0.0.1`
4. 点击 `Download Update`
5. 确认界面和 `Process Log` 中都有下载进度变化
6. 点击 `Install Update`

如果使用自动验证模式，执行 `npm run dev:electron:ota-local:auto` 后确认：

1. 应用启动后自动检查更新
2. 检测到更新后自动开始下载
3. 下载完成
4. 自动进入倒计时
5. 自动拉起安装器

## 流程 B：可重复执行的版本化本地测试

你可以不用改 `package.json`，直接继续发布下一个本地 OTA 版本：

```powershell
$env:BOOMSKILL_APP_VERSION = "0.0.2"
$env:BOOMSKILL_ELECTRON_OUTPUT_DIR = "dist-electron/local-ota/0.0.2"
npm run build:electron:ota:local

$env:BOOMSKILL_OTA_ADMIN_TOKEN = "boomskill-local-dev"
$env:BOOMSKILL_OTA_DIST_DIR = "dist-electron/local-ota/0.0.2"
npm run publish:ota:local
```

由于开发态 OTA 读取的当前应用版本来自 `Frontend/package.json`，所以只要你发布的目标版本号高于当前本地应用版本，就可以成功检测到更新。

## 常用环境变量

- `BOOMSKILL_OTA_FORCE_DEV_UPDATE=1`
  - 允许在开发态 Electron 中执行 OTA 检查。
- `BOOMSKILL_OTA_AUTO_CHECK_ON_START=0`
  - 禁用启动时自动检查更新。
- `BOOMSKILL_OTA_AUTO_DOWNLOAD=0`
  - 禁用检测到更新后的自动下载。
- `BOOMSKILL_OTA_AUTO_INSTALL_ON_DOWNLOAD=0`
  - 禁用下载完成后的自动安装。
- `BOOMSKILL_OTA_RESTART_DELAY_SECONDS=5`
  - 修改自动安装前的倒计时秒数。
- `BOOMSKILL_APP_VERSION=0.0.x`
  - 覆盖 `electron-builder` 使用的应用版本号。
- `BOOMSKILL_ELECTRON_OUTPUT_DIR=dist-electron/...`
  - 覆盖 Electron 构建输出目录。

## 说明

- 本地冒烟测试最适合验证 OTA 控制流程和安装器接管流程是否正确。
- `Process Log` 会保留所有 `[ota]` 日志，便于你核对事件顺序。
- 如果你想验证“全自动静默链路”，保持 `BOOMSKILL_OTA_AUTO_DOWNLOAD=1` 和 `BOOMSKILL_OTA_AUTO_INSTALL_ON_DOWNLOAD=1` 即可。
