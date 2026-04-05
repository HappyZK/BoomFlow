# BoomFlow Tauri 迁移进度

最后更新：2026-04-05

## 当前状态

- 当前开发分支：`dev-tauri`
- 已提交基线：`644b962` (`feat(tauri): add tauri desktop baseline`)
- 基线之后已连续完成多轮 Tauri 迁移收口
- 当前剩余的主要功能缺口已收敛为 OTA

## 已完成

### 1. Tauri 基线已落地

- `Frontend` 已从 Electron 桌面入口切到 Tauri v2
- 新增 `Frontend/src-tauri/`
- `package.json` 已切换到 Tauri 开发/构建脚本
- 能生成 Windows Tauri 应用和 NSIS 安装包

### 2. 前端桌面 API 已迁到 Tauri 适配层

- `boomflowApi` 已支持：
  - Electron
  - Tauri
  - 浏览器预览 fallback
- 已处理 Tauri `invoke` 的参数包裹方式
- 已支持 Tauri 事件订阅：
  - `allegro:log`
  - `resource-update:status`

### 3. 已迁移的核心桌面能力

- 设置读写
- 窗口控制
- 文件/目录选择
- 临时 BMP 写入
- `Cadence/` 资源打包与访问
- Windows 字体查询
- Allegro / Capture 可执行文件自动发现
- Allegro / Capture bridge 状态探测
- `install` 安装流程（`allegro.ilinit` / `capAutoLoad`）
- 阻塞型系统探测已开始迁移到后台阻塞线程执行（`spawn_blocking`）

### 4. 已接通的 CAD 核心命令

- `capturePing`
- `getCaptureBomData`
- `exportCaptureBom`
- `captureReannotate`
- `placeSilk`
- `autoVia`
- `addDynShape`
- `createPad`
- `getSymbolList`
- `exportSymbols`
- `getInstalledPackages`
- `installPackage`
- `uninstallPackage`
- `updatePackage`
- `createFootprint`
- `createSymbol`
- `downloadComponentFile`
- `placeComponent`
- `searchExternal`
- `aiRecognize`

### 5. 已做的产品侧收口

- 启动时不再自动执行 `autoDetectAllegro`
- 启动时不再自动执行 `diagnose`
- 首页已暂时移除首版未支持入口：
- 首页已恢复 `Component Library` 入口
- 首页已恢复 `Library Creator` 手动建库入口
- 首页已恢复 `Library Creator / Search Online` 入口
- 首页已恢复 `Library Creator / AI Recognition` 入口

### 6. 已做的构建体验优化

- 新增快速前端构建脚本：`build:frontend`
- 新增桌面快速检查脚本：`check:desktop`
- 新增不打安装包的快速桌面编译脚本：`build:desktop:quick`
- Rust profile 已调整为更偏向开发速度的配置

## 仍未完成

### 1. 明确未迁移功能

当前首版核心命令级迁移已补齐，剩余工作主要集中在 OTA 与真实环境联调。

### 2. OTA 已接入首版

- Tauri 桌面端已接入官方 updater，并复用现有 `resource update` 命令名与事件流
- 当前策略固定为 `Windows / stable-only / 整包 OTA`
- 启动后自动检查并后台下载，下载完成后在设置页提示 `Apply & Restart`
- 已补齐后端动态 updater JSON、签名公钥、发布脚本与 CI workflow
- 仍待补的主要是测试环境与真实发布环境联调

### 3. 真实环境联调还不完整

虽然构建和打包已经能过，但以下还缺少系统性联调确认：

- Allegro 实际运行态下的工具命令稳定性
- Capture 实际运行态下的 BOM / reannotate 稳定性
- 安装流程在真实 Cadence 环境里的完整验证
- 大文件/长时命令的 UI 反馈与超时行为

## 当前已知问题

### 1. 运行时性能仍需继续优化

当前已做过两轮减负：

- 进程检测改为隐藏窗口执行，避免频繁弹黑窗
- 进程状态加缓存
- 阻塞型自动检测 / 字体查询 / 状态探测开始迁移到 `spawn_blocking`
- bridge 状态轮询间隔放宽到 30s
- 首页 `HomeView` 已做 `memo`
- 启动时移除了自动检测与自动诊断

但用户反馈仍有两类体感问题需要继续追：

- 刚启动时会卡住 2 到 3 秒
- 在 `Capture` 工具页点击 `Back` 返回首页时仍有约 1 秒顿挫感

### 2. Lint 不是全绿

当前剩余 ESLint 问题是仓库既有问题，不是这次 Tauri 迁移新引入：

- `Frontend/src/components/style-provider.tsx`
- `Frontend/src/features/boomflow/hooks/use-bmp-preview.ts`

### 3. 最近一轮迁移涉及文件

本轮 `OTA v1` 迁移相关的前端/桌面/后端改动文件：

- `Frontend/src-tauri/src/resource_update.rs`
- `Frontend/src-tauri/src/commands.rs`
- `Frontend/src-tauri/src/lib.rs`
- `Frontend/src/features/boomflow/views/settings-view.tsx`
- `Frontend/scripts/publish-tauri-ota.cjs`
- `.github/workflows/publish-ota.yml`
- `Backend/internal/ota/service.go`
- `Backend/internal/httpapi/router.go`
- `docs/tauri-migration-progress.md`

这些改动主要覆盖 Tauri 整包 OTA 客户端、后端动态更新响应、发布链路切换以及进度文档同步。

## 最近验证

基于当前工作区最近执行过的验证：

- `npm.cmd run check:desktop`：通过
- `cargo check --manifest-path Frontend/src-tauri/Cargo.toml`：通过
- `go test ./...`：通过
- `npm.cmd run build`：通过
- `npm.cmd run build:desktop`：通过

基于 `dev-tauri` 主干已验证过：

- `npm run build:desktop:debug`：通过
- 可生成 Tauri Windows debug 安装包

说明：

- 当前最新未提交改动之后，完整 `build:desktop` 已重新验证过
- 当前 NSIS OTA 产物为 `BoomFlow Desktop_0.1.0_x64-setup.exe` 与对应 `.sig`

## 建议的下一步

按优先级建议继续这样推进：

1. 完成 OTA 发布链路的本地整体验证
2. 在测试服务器上做一轮真实 OTA 联调
3. 做一轮真实 Cadence 环境联调
4. 继续排查启动卡顿和 `Capture -> Back` 顿挫

如果按“首版可用”优先级排序，后续待收口项大致是：

- `OTA 联调`
- `真实 Cadence 联调`
- `运行时性能体验`
