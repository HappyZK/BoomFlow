# BoomFlow Tauri 迁移进度

最后更新：2026-04-05

## 当前状态

- 当前开发分支：`dev-tauri`
- 已提交基线：`644b962` (`feat(tauri): add tauri desktop baseline`)
- 基线之后已连续完成多轮 Tauri 迁移收口
- 当前剩余的主要功能缺口已收敛为 `aiRecognize` 和 OTA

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

### 5. 已做的产品侧收口

- 启动时不再自动执行 `autoDetectAllegro`
- 启动时不再自动执行 `diagnose`
- 首页已暂时移除首版未支持入口：
- 首页已恢复 `Component Library` 入口
- 首页已恢复 `Library Creator` 手动建库入口
- 首页已恢复 `Library Creator / Search Online` 入口，仅 `AI Recognition` 仍标记为 `Coming soon`

### 6. 已做的构建体验优化

- 新增快速前端构建脚本：`build:frontend`
- 新增桌面快速检查脚本：`check:desktop`
- 新增不打安装包的快速桌面编译脚本：`build:desktop:quick`
- Rust profile 已调整为更偏向开发速度的配置

## 仍未完成

### 1. 明确未迁移功能

以下命令在 Tauri 侧仍然是 stub / unavailable：

- `aiRecognize`

### 2. OTA 还没开始

- 当前 `resource update` 相关接口只是返回 `disabled`
- 还没有接入 Tauri 整包更新
- 发布/签名/升级链路还未重建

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

本轮 `searchExternal` 迁移相关的前端/桌面改动文件：

- `Frontend/src-tauri/Cargo.lock`
- `Frontend/src-tauri/Cargo.toml`
- `Frontend/src-tauri/src/commands.rs`
- `Frontend/src-tauri/src/external_search.rs`
- `Frontend/src-tauri/src/lib.rs`
- `Frontend/src/features/boomflow/views/library-creator/library-creator-view.tsx`
- `docs/tauri-migration-progress.md`

这些改动主要覆盖 `searchExternal` 迁移、`Search Online` 入口恢复以及进度文档同步。

## 最近验证

基于当前工作区最近执行过的验证：

- `npm.cmd run check:desktop`：通过
- `npm.cmd run build`：通过

基于 `dev-tauri` 主干已验证过：

- `npm run build:desktop:debug`：通过
- 可生成 Tauri Windows debug 安装包

说明：

- 当前最新未提交改动之后，完整 `build:desktop:debug` 已重新验证过
- 如果要进入下一阶段开发，建议先补一次完整桌面打包验证，再继续新增功能

## 建议的下一步

按优先级建议继续这样推进：

1. 先提交当前未提交的启动减负和构建优化改动
2. 继续排查启动卡顿和 `Capture -> Back` 顿挫
3. 做一轮真实 Cadence 环境联调
4. 再决定下一个功能缺口优先补哪块

如果按“首版可用”优先级排序，后续待选项大致是：

- `外部搜索`
- `AI 识图`
- `OTA`

当前不建议直接跳到 OTA，应该先把运行时稳定性和核心工具联调做扎实。
