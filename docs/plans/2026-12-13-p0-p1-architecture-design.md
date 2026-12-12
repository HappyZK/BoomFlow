# BoomFlow P0 & P1 架构演进落地设计稿

> **文档日期**：2026-12-13
> **基线版本**：`BoomFlow v0.3.9`（Tauri `2.10.3` / React `19.2` / Vite `8` / Rust 2021 / Go 零依赖 Bridge）
> **已拍板决策**：
> 1. **P1-1 类型契约生成**：采用 **方案 A（`ts-rs`）**（稳定正式版、零 Release 运行时开销、兼容 `silk.rs` 的 `tauri::ipc::Response` 二进制返回、支持按模块渐进迁移）。
> 2. **文档同步**：同步更新 [Frontend/docs/commands.rs 全面架构重构计划.md](../../Frontend/docs/commands.rs%20全面架构重构计划.md)，并将本设计稿归档于 `docs/plans/`。
> 3. **P1-2 `EVENT:` 推送通道**：**Allegro 与 OrCAD Capture 双端同步接入**（首批覆盖 `design.changed`、`skill.form.event`、`pick.state`、`capture.design.changed`）。

---

## 0. 目标架构全景

```mermaid
flowchart TB
    subgraph FE["Frontend (React 19 + TypeScript)"]
        REG["ToolRegistry (声明式 Manifest + React.lazy)"]
        HOME["HomeView / Bento Grid"]
        CONTENT["AppContent (统一容器 + 宽窄窗骨架)"]
        API["Domain API Modules (ts-rs 生成类型 + 薄 invoke)"]
        EV_FE["Bridge Event Subscriber (Tauri Event)"]
        REG --> HOME
        REG --> CONTENT
        CONTENT --> API
        EV_FE --> CONTENT
    end

    subgraph RUST["Tauri v2 Rust Core (src-tauri)"]
        LIFE["RuntimeRegistry (setup / shutdown LIFO 清理栈)"]
        CMD["commands/* (薄路由层)"]
        DOM["Domain Modules (silk / footprint_hub / ibom / custom_skill / lcsc / ...)"]
        SCOPE["SessionScope Manager (交互会话与副作用回收)"]
        HUB["BridgeEventHub (Allegro + Capture 长连接订阅 + 重连)"]
        BR["bridge.rs (请求/响应 + AtomicSeq ID)"]
        TSGEN["ts-rs Contract Export (feature = ts-export)"]
        CMD --> DOM
        DOM --> BR
        DOM --> SCOPE
        LIFE --> DOM
        LIFE --> HUB
        LIFE --> SCOPE
        HUB --> EV_FE
        TSGEN -. "cargo test 导出" .-> API
    end

    subgraph GO["Native Go Bridge (boomflow_bridge_server.exe)"]
        ALG_SRV["allegroServer (FIFO 队列 + EVENT 广播 Hub)"]
        CAP_SRV["captureRouter (已有 FIFO + EVENT 广播 Hub)"]
    end

    subgraph EDA["Cadence SPB 16.6 - 24.1"]
        SKILL["boomflow_bridge.il (FIFO 队列 + mtime 热重载 + Timer 回收 + EVENT 发射)"]
        TCL["capture_bridge.tcl (已有 mtime 热重载 + EVENT 发射 + 活动设计监听)"]
    end

    API <--> CMD
    BR <-->|"TCP 短连接 (HMAC)"| ALG_SRV
    BR <-->|"TCP 短连接 (HMAC)"| CAP_SRV
    HUB <-->|"TCP 长连接 subscribe (HMAC)"| ALG_SRV
    HUB <-->|"TCP 长连接 subscribe (HMAC)"| CAP_SRV
    ALG_SRV <-->|"ipcBeginProcess stdio"| SKILL
    CAP_SRV <-->|"stdin / stdout 管道"| TCL
```

---

## 1. P0-1：前端声明式 `ToolRegistry` 与按需懒加载

### 1.1 目标
消除分散在 `constants.ts`（`SKILL_TOOL_ITEMS`）、`home-view.tsx`（`MAINTENANCE_TOOL_IDS` / `BETA_TOOL_IDS` / `NEW_TOOL_IDS` / `HERO_TOOL_ID`）与 `app-content.tsx`（`FLEX_FILL_TOOL_IDS` / `FULL_WIDTH_TOOL_IDS` / 21 个静态 View `import` 与 `if` 分支）的四处硬编码，改为内聚的自描述工具注册表 + `React.lazy` 分包加载 + 卡片悬停预加载（`preloadTool`）。

### 1.2 目录结构
```text
Frontend/src/features/boomflow/tools/
├─ types.ts                 # ToolDescriptor / ToolStatusBadge / ToolLayoutSpec / defineTool()
├─ definitions.ts           # 全部 21 个工具的统一声明（元数据 + 布局 + 徽章 + lazy loader）
├─ registry.ts              # 唯一性校验、getToolById / getToolsByCategory / preloadTool / TOOL_REGISTRY
└─ index.ts                 # 桶导出
```

### 1.3 兼容约束
- 保留 `constants.ts` 中 `SKILL_TOOL_ITEMS` 的只读导出代理（映射到 `TOOL_REGISTRY`），确保历史外部引用不破坏；
- 保留 `HOME_CARD_ORDER_STORAGE_KEY`（`boomflow-home-card-order-v1`）与拖拽排序逻辑完全一致；
- 保留 `AppContent` 的宽窄窗平滑缩放骨架屏和 `AnimatePresence` 动效；
- 为 `<Suspense>` 提供轻量高度占位，并配合 `home-view.tsx` 卡片 `onMouseEnter` / `onFocus` 预加载 chunk，避免切页白屏闪烁。

---

## 2. P0-2：Rust 后端模块化拆分与 `RuntimeRegistry` 生命周期

### 2.1 目标
- 解决 `src-tauri/src/commands.rs` 膨胀至 3,100+ 行 / 75 命令的维护瓶颈；
- 保持 Tauri v2 全部 135 个平铺 IPC 命令名 100% 不变（不引入 `plugin:xxx|yyy` 前缀破坏与冗余 ACL 配置）；
- 引入 `RuntimeModule` / `RuntimeRegistry`（借鉴 Cordis 可逆副作用清理栈），在 `lib.rs` 中统一托管所有有状态子系统的 `on_setup`（正序）与 `on_shutdown`（逆序 LIFO）。

### 2.2 目录结构
```text
Frontend/src-tauri/src/
├─ lib.rs                         # 装配器：注册 RuntimeRegistry + invoke_handler
├─ runtime.rs                     # RuntimeModule trait 与 RuntimeRegistry（LIFO 关闭栈）
├─ util.rs                        # run_blocking_command / string_field / number_field / parse_skill_json_result
├─ commands/
│  ├─ mod.rs                      # re-export 全部 75 个原 commands.rs 命令
│  ├─ system_cmds.rs              # settings / cadence_env / switch_cadence_version / auto_detect_* / fonts / open_local_path / write_*_file
│  ├─ window_cmds.rs              # get_window_state / set_always_on_top / minimize / close / set_window_zoom / set_window_size
│  ├─ bridge_cmds.rs              # get_bridge_status / get_capture_bridge_status / set_allegro_bridge_target_port / set_capture_active_design / run_install / diagnose / capture_ping
│  ├─ capture_cmds.rs             # bom / annotate / inspect / reannotate / offpage(6) / property_manager(5)
│  ├─ allegro_cmds.rs             # auto_via / diff_via_keepout(3) / pad_corner_void(3) / color_preset(5) / lib_path(4) / quick_grids / quick_export / add_dyn_shape / symbol(2) / package(4)
│  └─ lcsc_cmds.rs                # lcsc_*(7) / create_footprint / create_symbol / search_external / ai_recognize / save_temp_silk_bmp
```

---

## 3. P1-1：`ts-rs` 契约生成与前端 API 分域拆解（方案 A）

### 3.1 `ts-rs` 零运行时开销接入
- 在 `Frontend/src-tauri/Cargo.toml` 添加可选依赖 `ts-rs`（`features = ["serde-json-impl"]`）与 Cargo feature `ts-export`；
- 仅在 `cargo test --features ts-export export_bindings` 时向 `Frontend/src/features/boomflow/generated/` 输出 `.ts` 契约文件，**Release 构建零依赖、零体积增量**；
- 首批 Tier 1 覆盖已有强类型 DTO 模块：`error.rs`、`models.rs`、`lcsc/ir.rs`、`env_shortcut.rs`、`custom_skill.rs`、`ibom.rs`（`silk.rs` 的 DTO 同样可导出而不影响 `tauri::ipc::Response` 二进制返回）；
- `Frontend/package.json` 增加 `gen:types` 脚本用于本地同步与 CI 漂移校验。

### 3.2 `boomflow-api.ts` 分域拆分
```text
Frontend/src/features/boomflow/api/
├─ transport.ts          # invokeDesktop / listenEvent / API 错误归一化
├─ core-api.ts           # settings / window / bridge / install / diagnose / ota / files
├─ allegro-api.ts        # allegro 全部工具命令
├─ capture-api.ts        # capture 全部工具命令
├─ lcsc-api.ts           # lcsc / library creator / ai_recognize
├─ silk-api.ts           # silk_*
├─ footprint-hub-api.ts  # footprint_hub_*
├─ ibom-api.ts           # ibom_*
├─ custom-skill-api.ts   # custom_skill_*
└─ boomflow-api.ts       # 薄聚合门面（向后兼容全部现有 import）
```

---

## 4. P1-2：Bridge 通信升级（Allegro & Capture 双端统一）

### 4.1 Go Bridge（`Native/cadence_bridge_server/main.go`）
1. **`allegroServer` 增加 FIFO 串行派发队列**：对齐 `captureRouter`，增加 `activeRequestID` + `queue []string` + `popNextLocked()`，彻底消除并发请求直写 stdout 导致的覆盖与乱序；`ping` 响应兼容补充 `protocol: 2`、`busy`、`pendingCount`。
2. **双模式共享 `eventHub` 主动推送通道**：
   - 宿主 → Go stdin：`EVENT:<topic>:<compact-json>\n`（Allegro 旧 `NOTIFY:designName:<name>` 同步兼容广播为 `EVENT:design.changed:{"designName":"..."}`）；
   - Client → Go TCP：HMAC 鉴权后发 `{"id":"sub-1","command":"subscribe","params":{"topics":["*"]}}` 建立长连接订阅流；
   - 每个订阅者使用独立有界 channel（容量 128）+ 独立写 goroutine，慢消费者不阻塞 `stdinLoop` 与正常 `RESPONSE:`；
   - Capture `captureRouter` 在 `ping`/`status` 响应中同步补充 `protocol: 2`，并复用同一套 `eventHub`。

### 4.2 Allegro SKILL（`Cadence/allegro/boomflow_bridge.il`）
1. **FIFO 请求队列**：用 SKILL `tconc` 替换单槽 `BridgeCurrentRequestId`/`BridgeCurrentCommand`，上限 64 条（超限返回 `ERROR:QUEUE_FULL`）。
2. **`mtime:size` 工具脚本自动热重载**：新增 `boomflow_ensure_tool_loaded(filePath @optional guardSym)`（使用 `fileTimeModified` + `fileLength` + `makeTable`，全部 `errset` 保护，兼容 SPB 16.6–24.1）；`bridge.rs` 移除 `auto_via`/`silk` 特判，并自动兼容尚未重启的旧版 `boomflow_bridge.il`。
3. **事件发射与定时器回收**：新增 `boomflow_bridge_emit_event(topic jsonPayload)`；记录 `BridgeDesignTimerId`，在停止/重启桥接时调用 `axlUIWTimerRemove` 回收；切板时同时推送 `NOTIFY:designName:` 与 `EVENT:design.changed`。

### 4.3 OrCAD Capture Tcl（`Cadence/capture/capture_bridge.tcl` & `tools/design_session.tcl`）
1. 新增 Tcl 8.4 兼容的 `::BoomFlowCapture::emitEvent {topic payloadJson}`，在 router 模式下向 `$routerPipe` 输出单行 `EVENT:<topic>:<json>`；
2. 在 `design_session.tcl::setActiveDesignJson` 成功切图后主动发射 `capture.design.changed`；
3. 在 `capture_bridge.tcl` router 模式启动后挂载轻量周期检查（`after 2500`，记录 `designPollTimerId` 并在 `stopBridge` 中 `after cancel`），仅当活动设计路径变化时发射 `EVENT:capture.design.changed:{"name":"...","path":"..."}`。

### 4.4 Rust 端（`bridge.rs`、`bridge_events.rs`、`session_scope.rs`）
1. 修复 `bridge.rs::create_bridge_request_id()` 同毫秒碰撞（增加 `AtomicU64` 递增序号 `{ms}-{pid}-{seq}`）；
2. 新增 `BridgeEventHub`（实现 `RuntimeModule`）：分别对当前选中的 Allegro 端口与 Capture `8330` 端口维护轻量长连接订阅（旧版 Go Bridge 拒绝 `subscribe` 时静默降级回轮询），收到事件后通过 `bridge://allegro-event` / `bridge://capture-event` 转发给前端，同时在 Allegro 切换目标端口或断线时联动 `SessionScopeManager`；
3. 新增 `SessionScopeManager`（实现 `RuntimeModule`）：统一管理跨轮次交互会话的清理钩子（接入 `custom_skill` 活跃虚拟表单，并在端口切换、断线、应用退出时自动清理）；
4. 前端 [use-bridge-status.ts](../../Frontend/src/features/boomflow/hooks/use-bridge-status.ts) 与 `api/core-api.ts` 接入 `onAllegroBridgeEvent` / `onCaptureBridgeEvent`，实现切板与事件实时响应。

---

## 5. 实施与验收清单

- [x] **P0-1**：前端 `ToolRegistry` + `React.lazy`（`npm run build`、`npm run lint`、验证分包与全部 21 工具）
- [x] **P0-2**：Rust `util.rs` + `commands/*` + `runtime.rs`（`cargo check`、`cargo test`、135 命令名零 diff）
- [x] **文档同步**：更新 `Frontend/docs/commands.rs 全面架构重构计划.md`
- [x] **P1-1**：`ts-rs` 契约导出 + `boomflow-api.ts` 分域拆分（`npm run gen:types`、`npm run build`、`eslint`）
- [x] **P1-2a**：Go Bridge FIFO + 双端 `EVENT:` Hub + `bridge.rs` AtomicSeq（`go test -v ./...` 4/4 通过 + 静态编译验证）
- [x] **P1-2b**：Allegro SKILL FIFO / 热重载 / Timer 回收 / `EVENT:` + Capture Tcl 8.4 兼容 `EVENT:` 推送（纯 ASCII 与括号平衡校验通过）
- [x] **P1-2c**：Rust `BridgeEventHub` + `SessionScopeManager` + 前端事件监听 + 全量回归验证（Rust 93 passed / 0 failed）
