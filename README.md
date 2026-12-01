# BoomFlow

面向 Cadence Allegro PCB Editor 与 OrCAD Capture CIS 的开源桌面效率工具集（Tauri v2 + React + Rust + 零依赖原生 Go 桥接 + SKILL/Tcl）。

- 仓库地址：`https://github.com/HappyZK/BoomFlow`
- 终端运行零 Node.js 依赖：内置纯 Go 标准库编译的 `boomflow_bridge_server.exe`，直接通过本地 HMAC-SHA256 TCP 协议与 Allegro / OrCAD Capture 双向通信
- 默认通过 **GitHub Releases** 自动检查与签名更新，同时完整保留 `Backend/` 私有自托管 OTA 方案

## 功能概览

- **Allegro PCB 工具**：丝印文字/BMP 导入与镜像、自动打孔（Auto Via）、动态铜皮（Dynamic Shape）、焊盘创建（Create Pad）、封装/符号导出（Export Symbol）、快速格点与导出
- **OrCAD Capture 工具**：原理图 BOM 读取与导出、元件重标注、Off-Page 自动生成与桥接诊断
- **一键环境检测与安装**：自动探测 Cadence SPB 路径并写入 `allegro.ilinit` 与 Capture 入口
- **内置自动更新**：基于 Tauri v2 Updater，默认拉取 GitHub Releases 的 `latest.json`

## 仓库结构

```text
BoomFlow/
├─ Cadence/
│  ├─ allegro/                   # Allegro SKILL 桥接与工具脚本
│  └─ capture/                   # OrCAD Capture Tcl 桥接脚本
├─ Native/
│  ├─ cadence_bridge_server/     # 纯 Go 零依赖原生 TCP 桥接服务端（Allegro + Capture）
│  └─ capture_tcl_extension/     # 可选私有加密构建用的 Capture 原生扩展
├─ Frontend/                     # Tauri v2 (Rust) + React + Vite 桌面应用
│  ├─ src/
│  ├─ src-tauri/
│  ├─ scripts/                   # 开源构建、GitHub latest.json 生成、私有加密/发布脚本
│  └─ docs/                      # OTA 与 CI 文档
├─ Backend/                      # 可选私有部署 OTA 服务端（Go + Docker / 1Panel）
├─ ComponentLibrary/             # 元器件库服务端（Go）
├─ Landing/                      # 官网着陆页（Next.js）
└─ Doc/                          # 架构与 Cadence API 参考文档
```

## 开发与构建

### 环境要求（仅开发/构建机需要，最终用户无需安装 Node.js / Rust / Go）

- Windows 10/11
- Node.js 20+
- Rust / Cargo（Tauri v2 构建）
- Go 1.21+（编译 `Native/cadence_bridge_server`）

### 本地开发

```bash
cd Frontend
npm install

# 启动 Tauri 桌面开发模式
npm run dev:desktop
```

### 构建开源桌面安装包（无需安装 Cadence）

```bash
cd Frontend
npm run build:desktop
```

构建脚本会自动编译 `Native/cadence_bridge_server` 为 `Cadence/boomflow_bridge_server.exe`，并打包明文 `Cadence/` 脚本与 Windows NSIS 安装包。

## OTA 自动更新

### 1. 默认模式：GitHub Releases（推荐）

客户端默认访问 `https://github.com/HappyZK/BoomFlow/releases/latest/download/latest.json`（可通过 `BOOMFLOW_GITHUB_REPO=owner/repo` 指向你的 Fork）。

推送 tag（如 `v0.1.15`）即可由 `.github/workflows/release.yml` 自动完成测试、打包、签名、生成 `latest.json` 与发布。详细配置见 [Frontend/docs/resource-ota.md](Frontend/docs/resource-ota.md) 和 [Frontend/docs/ota-ci.md](Frontend/docs/ota-ci.md)。

### 2. 可选模式：私有 / 自托管 OTA 部署

如需私有化部署更新服务，仓库完整保留了 `Backend/` Go OTA 后端与 1Panel / Docker 部署说明：

- 客户端构建或运行时设置 `BOOMFLOW_RESOURCE_OTA_BASE_URL=https://your-ota-host`（或直接指定 `BOOMFLOW_RESOURCE_OTA_FEED_URL`）即可切换至私有 OTA
- 启动统计遥测默认关闭，仅在显式配置 `BOOMFLOW_TELEMETRY_BASE_URL` 时启用
- 私有加密打包脚本保留在 `npm run build:desktop:protected` / `npm run build:desktop:signed`（配置模板见 `Frontend/protected-build.config.example.json`）

## 关键文档

- [Desktop OTA 与私有部署指南](Frontend/docs/resource-ota.md)
- [CI 发版配置（GitHub Actions / Gitea）](Frontend/docs/ota-ci.md)
- [Bridge 通信架构说明](Doc/bridge_architecture.md)
- [PDF 方框图绘制到 OrCAD Capture 流程](Doc/orcad-capture-pdf-vector-redraw.md)

## License

本项目基于 [MIT License](LICENSE) 开源。
