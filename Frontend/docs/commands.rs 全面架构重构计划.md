# commands.rs 全面架构重构记录（已落地）

> **状态**：✅ 已完成落地（2026-12-13，基线版本 `v0.3.9`）
> **演进上下文**：原规划撰写于 `1,113 行 / 37 命令` 阶段；截至 `v0.3.9`，单体 `commands.rs` 已膨胀至 `3,091 行 / 75 命令`，`lib.rs` 平铺注册达 `135` 个命令。本次重构结合 [docs/plans/2026-12-13-p0-p1-architecture-design.md](../../docs/plans/2026-12-13-p0-p1-architecture-design.md) 落地为目录模块化拆分 + `RuntimeRegistry` 生命周期托管，保持全部 135 个前端 IPC 命令名 100% 兼容。

---

## 落地后的模块结构

```text
Frontend/src-tauri/src/
├─ lib.rs                           # 应用装配器：注册 RuntimeRegistry + invoke_handler（135 命令）
├─ runtime.rs                       # RuntimeModule trait + RuntimeRegistry（setup 正序 / Exit 逆序 LIFO 清理）
├─ util.rs                          # 共享工具：run_blocking_command / string_field / number_field / bool_field / parse_skill_json_*
├─ commands/
│  ├─ mod.rs                        # glob re-export（保留 Tauri 生成的 __cmd__* 宏可见性）
│  ├─ system_cmds.rs                # settings / cadence_env / switch_cadence_version / auto_detect_* / fonts / write_*_file / open_local_path
│  ├─ window_cmds.rs                # window state / topmost / minimize / close / zoom / VSync 平滑缩放动画
│  ├─ bridge_cmds.rs                # diagnose / get_*bridge_status / target port & active design / capture_ping / run_install
│  ├─ capture_cmds.rs               # Capture BOM / NC 标注 / 位号重标 / 跨页连接(6) / 属性管理器(5)
│  ├─ allegro_cmds.rs               # auto_via / quick_grids / quick_export / add_dyn_shape / export_symbol(2) / package_manager(4)
│  ├─ allegro_layout_cmds.rs        # diff_via_keepout(3) / pad_corner_void(3) / color_preset(5) / lib_path(4)
│  └─ lcsc_cmds.rs                  # save_temp_silk_bmp / create_footprint / create_symbol / search_external / ai_recognize / lcsc_*(6)
└─ (独立重型领域模块)
   ├─ silk.rs                       # 真矢量丝印引擎
   ├─ env_shortcut.rs               # Allegro ENV 快捷键管理
   ├─ custom_skill.rs               # 自定义 SKILL 托管与虚拟表单改写
   ├─ footprint_hub.rs              # 封装工作台与无头 Worker
   ├─ ibom.rs                       # Interactive BOM
   └─ resource_update.rs            # OTA 更新管理器
```

---

## 本次顺带消除的重复代码

- `src/util.rs` 统一收敛 `run_blocking_command`、`string_field`、`number_field`、`bool_field`（同步清理 `footprint.rs` 中的本地副本）；
- 新增 `util::parse_skill_json_ok` 消除 `diff_via_keepout` / `pad_corner_void` / `color_preset` / `lib_path` 共 14 处重复的 JSON 解析 + `ok` 字段错误映射；
- 新增 `util::parse_skill_json_array` 消除 `get_symbol_list` 与 `get_installed_packages` 的双重 JSON 字符串解包重复；
- 新增 `allegro_cmds::execute_package_action` 收拢 `install_package` / `uninstall_package` / `update_package` 三胞胎逻辑。

---

## 后续新增 Command 开发规范

1. **按域归档**：
   - 已有重型独立模块（如 `silk.rs`、`footprint_hub.rs`、`ibom.rs`、`env_shortcut.rs`、`custom_skill.rs`）→ 直接留在对应领域模块；
   - 常规系统/桥接/Capture/Allegro/LCSC 命令 → 放入 `src/commands/<domain>_cmds.rs`，自动通过 `commands/mod.rs` 的 `pub use ...::*;` 暴露到 `commands::*`；
   - 新增独立有状态后台子系统 → 实现 `crate::runtime::RuntimeModule` 并在 `lib.rs` 注册到 `RuntimeRegistry`。
2. **严禁本地复制工具函数**：统一使用 `crate::util::{run_blocking_command, string_field, number_field, bool_field, parse_skill_json_ok, parse_skill_json_array}`。
3. **优先强类型 DTO**：新命令的入参与返回结构体优先定义具名 `Serialize` / `Deserialize` Struct 并接入 `ts-rs`（`#[cfg_attr(feature = "ts-export", derive(ts_rs::TS))]`），避免新增 `payload: Value` 透传。
