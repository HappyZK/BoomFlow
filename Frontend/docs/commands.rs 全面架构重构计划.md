# commands.rs 全面架构重构计划

## Context

commands.rs 当前 1113 行、37 个 command handler，其中 9 个包含大量内联业务逻辑（共 ~559 行）。多个命令存在重复模式（package 三胞胎、offpage 参数归一化、component 参数校验、JSON 双重解析）。`string_field`/`number_field` 在 4 个文件中各复制一份。目标：建立清晰的分层架构和开发规范，让 commands.rs 成为纯路由层，后续新增命令自然遵循约定。

## 架构设计

```
commands.rs          — 纯路由层（~220 行），每个 command 3-5 行
├── util.rs          — 共享工具函数
├── allegro_ops.rs   — Allegro 工具命令（auto_via, add_dyn_shape）
├── capture_ops.rs   — Capture 桥接命令（reannotate, bom, offpage 等）
├── component_lib.rs — 元器件库操作（download, place）
├── package_manager.rs — 包管理（get_installed, install/uninstall/update）
├── diagnostics.rs   — 诊断与 BMP 工具（diagnose, save_temp_silk_bmp）
├── silk.rs          — [已有] 丝印放置
├── pad.rs           — [已有] 焊盘创建
├── footprint.rs     — [已有] 封装创建
└── (其余 11 个模块不变)
```

## 新建文件

### 1. `src/util.rs` (~60 行) — 消除 4x 重复

```rust
pub fn string_field(payload: &Value, key: &str, default: &str) -> String
pub fn number_field(payload: &Value, key: &str, default: f64) -> f64
pub async fn run_blocking_command<T, F>(task: F) -> CommandResult<T>
pub fn parse_skill_json_result(raw: &Value) -> Value  // 消除 get_symbol_list / get_installed_packages 的双重 JSON 解析
```

### 2. `src/allegro_ops.rs` (~90 行)

- `pub fn auto_via(app, payload) -> CommandResult<BridgeCommandResult>`
- `pub fn add_dyn_shape(app, payload) -> CommandResult<BridgeCommandResult>`
- 私有 `execute_and_validate_nil()` 消除两函数间的 nil 检查重复

### 3. `src/capture_ops.rs` (~110 行)

- `pub fn reannotate(app, payload) -> CommandResult<BridgeCommandResult>`
- `pub fn export_bom(app, payload) -> CommandResult<BridgeCommandResult>`
- `pub fn preview_offpage(app, payload) -> CommandResult<Value>`
- `pub fn apply_offpage(app, payload) -> CommandResult<Value>`
- `pub fn unsupported_capture_bom() -> Value`
- 私有 `normalize_offpage_params()` 消除 preview/apply 间的 15 行归一化重复

### 4. `src/component_lib.rs` (~70 行)

- `pub fn download_file(app, payload) -> CommandResult<Value>`
- `pub fn place(app, payload) -> CommandResult<Value>`
- 私有 `struct ComponentRequest` + `parse_component_request()` 消除 30 行校验重复

### 5. `src/package_manager.rs` (~55 行)

- `pub fn get_installed(app) -> CommandResult<Vec<Value>>`
- `pub fn execute(app, payload, kind: &str) -> CommandResult<()>` — 一个函数替代 install/uninstall/update 三个 27 行的复制粘贴

### 6. `src/diagnostics.rs` (~120 行)

- `pub fn save_temp_silk_bmp(app, payload) -> CommandResult<SaveTempSilkBmpResult>`
- `pub fn diagnose(app) -> DiagnoseResult`
- 私有 `validate_bmp_bytes()`, `normalize_bmp_bytes()`

## 修改文件

### `src/lib.rs` — 新增 6 个 mod 声明

在现有 mod 列表中按字母序添加：`allegro_ops`, `capture_ops`, `component_lib`, `diagnostics`, `package_manager`, `util`。

### `src/commands.rs` — 从 1113 行缩减到 ~220 行

- 删除所有内联业务逻辑、helper 函数、常量
- 删除 `run_blocking_command`, `string_field`, `number_field`, `validate_bmp_bytes`, `unsupported_capture_bom`, `MAX_TEMP_BMP_BYTES`
- 每个 command 改为 3-5 行 thin wrapper
- package 三胞胎改为调用 `package_manager::execute(app, &payload, "install"|"uninstall"|"update")`
- 更新 import：`use crate::util::run_blocking_command;`
- 保留 `search_external`（35 行，已简洁）和 `ai_recognize`（5 行）
- 保留 detect/font/bridge_status 等返回非 Result 类型的命令（它们的 unwrap_or_default 模式是 intentional）

### `src/silk.rs`, `src/pad.rs`, `src/footprint.rs` — 删除重复 helper

每个文件删除本地 `string_field`/`number_field`（~17 行），改为 `use crate::util::{string_field, number_field};`

## commands.rs 最终形态

```rust
use crate::{util, allegro_ops, capture_ops, component_lib, diagnostics, package_manager, ...};

// --- Settings ---
#[tauri::command] pub fn get_settings(app: AppHandle) -> SettingsState { settings::read_settings(&app) }
#[tauri::command] pub fn save_settings(app: AppHandle, patch: SettingsPatch) -> CommandResult<SettingsState> { settings::save_settings(&app, patch) }

// --- Window (synchronous, no blocking) ---
#[tauri::command] pub fn get_window_state(window: Window) -> CommandResult<WindowState> { ... }
#[tauri::command] pub fn set_always_on_top(window: Window, value: bool) -> CommandResult<WindowState> { ... }
#[tauri::command] pub fn minimize_window(window: Window) -> CommandResult<()> { ... }
#[tauri::command] pub fn close_window(window: Window) -> CommandResult<()> { ... }

// --- System detection (intentionally swallow errors) ---
#[tauri::command] pub async fn auto_detect_allegro(...) -> AutoDetectResult { spawn_blocking(...).unwrap_or_default() }
#[tauri::command] pub async fn auto_detect_capture(...) -> AutoDetectResult { spawn_blocking(...).unwrap_or_default() }
#[tauri::command] pub async fn get_system_font_families() -> SystemFontFamiliesResult { spawn_blocking(...).unwrap_or_default() }

// --- Bridge status (returns non-Result, intentionally) ---
#[tauri::command] pub async fn get_bridge_status(app: AppHandle) -> BridgeStatus { ... }
#[tauri::command] pub async fn get_capture_bridge_status(app: AppHandle) -> CaptureBridgeStatus { ... }

// --- Delegation pattern (标准模式) ---
#[tauri::command]
pub async fn auto_via(app: AppHandle, payload: Value) -> CommandResult<BridgeCommandResult> {
    util::run_blocking_command(move || allegro_ops::auto_via(&app, &payload)).await
}
// ... 其余 ~20 个 command 同样 3-5 行
```

## 开发规范（写入 CLAUDE.md 或代码注释）

### 新增 Command 的标准流程

1. **简单委托**（调用已有模块的函数）→ 直接在 `commands.rs` 加 3-5 行 thin wrapper
2. **有业务逻辑** → 在对应领域模块实现 `pub fn`，`commands.rs` 加 thin wrapper
3. **无对应模块** → 新建 `mod foo.rs`，加 `mod foo;` 到 `lib.rs`，实现后加 thin wrapper

### 必须遵守的约定

- `string_field` / `number_field`：始终 `use crate::util::{string_field, number_field}`，禁止本地复制
- `run_blocking_command`：始终 `use crate::util::run_blocking_command`，禁止直接调用 `spawn_blocking`（除非命令故意吞错误，需加注释说明）
- 返回类型：能返回 `CommandResult<T>` 的必须返回，方便前端错误处理
- 命名：模块函数名与 command handler 名一致（`auto_via` → `allegro_ops::auto_via`）
- 参数：模块函数接收 `&AppHandle` + `&Value`，内部提取字段；对于强类型场景可用 `Deserialize` 结构体

### 文件头模板

```rust
// <module_name>.rs — <领域描述>
//
// 职责：<一句话说明>
// 关联 commands：<列出对应的 command handler 名>

use crate::{bridge, error::{CommandError, CommandResult}, util};
```

## 执行顺序

1. 创建 `util.rs` + 注册 mod（不破坏现有代码）
2. 创建 5 个业务模块 + 注册 mod（不破坏现有代码）
3. 重写 `commands.rs` 委托到新模块（核心变更）
4. 清理 `silk.rs`/`pad.rs`/`footprint.rs` 的重复 helper
5. `cargo check` 验证零 warning

## 验证

- `cargo check` 零 warning
- `cargo clippy` 无新增 lint
- `lib.rs` invoke_handler 37 个命令注册不变
- git diff 确认每个命令的行为与重构前完全一致
