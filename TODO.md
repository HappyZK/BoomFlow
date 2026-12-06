# Roadmap & TODO — BoomFlow

> 最后更新：2026-12-03（当前版本：`v0.2.0`）
>
> 更多早期扩展功能构想见 [docs/feature-roadmap.md](docs/feature-roadmap.md)。

---

## ⏸️ 暂缓 / 备忘（Deferred）

### Cadence SPB 16.6 兼容适配（暂不启动，留待有 16.6 实测环境时评估）

> **前置条件**：需准备一台安装 Cadence SPB 16.6 的 Windows 实机环境，并明确是否仅适配开源明文版，还是同步适配私有加密构建（32 位 DLL）。

#### 核心技术差异
- **OrCAD Capture 16.6**：32 位进程 + 内置 **Tcl/Tk 8.4**（`tcl84.dll`），与 17.2+（64 位 + Tcl 8.6 `tcl86.dll`）存在语法与位数断层。
- **Allegro PCB Editor 16.6**：32 位进程；在 64 位 Windows 上可通过 `ipcBeginProcess` 正常拉起 64 位 `boomflow_bridge_server.exe`，核心 SKILL/IPC 桥接无需推翻。

#### 待办拆解

- [ ] **安装器与多版本并存**
  - `Frontend/src-tauri/src/system.rs`：`collect_common_cadence_roots()` 补充显式 `SPB_16.6` 候选路径。
  - `Frontend/src-tauri/src/lcsc/generator.rs`：`resolve_cadence_env()` 在多版本共存时优先尊重用户配置的 `cadence_root` / `allegro_exe`，而非总是取最高版本 `installations.first()`。
- [ ] **Allegro PCB 侧（低复杂度）**
  - `Cadence/allegro/boomflow_bridge.il`：修复 `boomflow_menu_load` 中 `axlVersion('version) < 17` 分支（清理旧品牌 GBK 菜单映射，解决 `[Tool About]` 检测不到导致每 5 秒重复插菜单的死循环）。
  - `Cadence/allegro/tools/quick_export.il`：将 `.scr` 头部的 `version 17.2` 改为按 `axlVersion('version)` 动态输出；16.6 默认板框层选用 `BOARD GEOMETRY/OUTLINE`；实测并处理 16.6 下 `pdf_out` 命令可用性与降级提示。
  - `Frontend/src-tauri/src/lcsc/allegro_builder.rs`：实测 16.6 下 `axlCompileSymbol`（`?silentOnOverwrite`）、`axlSaveDesign`（`?noMru`）、`make_axlPadStackDrill` 槽孔参数及 `newdrawfillin` 类型名兼容性，必要时按版本降级；确认 `axlStepSet` 在 16.6 不可用时优雅跳过 3D 绑定。
- [ ] **OrCAD Capture 侧（中~高复杂度，主要工作量）**
  - `Cadence/capture/capture_bridge.tcl`（~8,116 行）：将 Tcl 8.5+ 语法降级兼容至 Tcl 8.4（`dict` ~277 处、`lassign` ~166 处、`in`/`ni` ~16 处、`{*}` 参数展开 7 处、`clock milliseconds` 3 处），并在 16.6 实机回归 BOM / 重标注 / Off-Page / DNP-NC / `placeFromLibrary` 及中文 GBK 编码。
  - `Cadence/capture/OFF-PAGE.OLB`：验证 16.6 能否打开，如不兼容则另存为 16.6 格式（同时向上兼容 17.2+/24.1）。
  - `Frontend/src-tauri/src/lcsc/olb_builder.rs`：`locate_capture_tcl_toolchain()` 补充探测 16.6 `tclsh84.exe`（`tools/tcltk/8.4/bin/`、`tools/bin/`），实测 `XMATIC_XML2OLB` 参数签名与 16.6 `olb.xsd` Schema 差异（不兼容时确保平滑降级至 EDIF `.edf`）。
  - *（仅私有加密构建）* `Native/capture_tcl_extension/src/lib.rs` & `Frontend/scripts/build-protected-cadence-resources.cjs`：动态探测 `tcl86.dll` / `tcl84.dll`，交叉编译 32 位 DLL（`i686-pc-windows-msvc`），并在 `capture_bridge.protected.tcl` 按 `$tcl_platform(pointerSize)` 自动加载对应位数 DLL。

---

## 🚀 近期计划（Planned）

- [ ] **自定义 SKILL 托管平台进阶（Custom SKILL Host）**
  - **独立悬浮小窗口（Pop-out Floating Window）**：支持将任意已托管的 `.il` 虚拟表单弹出为独立的 Tauri 置顶小窗（Always-on-Top），贴边悬浮在 Allegro 画布旁操作不遮挡 PCB 视口
  - **加密 SKILL 支持（`.ile` / `.eil`）**：实测目标 Allegro 版本对 `axlForm*` 写保护解除能力，探索无源码运行时全局 Hook 接管加密脚本
  - **高级控件与交互补齐**：支持 `GRID`（表格）、`TREEVIEW`（树形控件）、`THUMBNAIL`，以及画布点选（`axlSelect` / `axlEnterPoint`）的异步解耦与提示协同
  - **参数记忆与多套预设（Presets）**：自动记住每个自定义 `.il` 上次填写的表单字段值，支持保存/切换多套参数模板与非侵入式字段中英文翻译
  - **多文件 SKILL 工具包导入**：支持 ZIP / 文件夹打包导入（自动关联外部 `.form`、子 `.il`、图标资源）
  - **桥接事件流升级**：将 [boomflow_bridge.il](Cadence/allegro/boomflow_bridge.il) 的单槽请求升级为 FIFO 队列，并在 [main.go](Native/cadence_bridge_server/main.go) 中增加 `EVENT:` 主动推送通道
- [ ] **Allegro 效率工具扩展**
  - 泪滴（Teardrops）一键添加/移除管理
  - 差分对按命名规则自动识别与创建
  - DRC 违规报告可视化解析与定位
  - 叠层（Cross-Section）与网络走线长度报告
- [ ] **OrCAD Capture 原理图工具扩展**
  - 原理图元件属性批量编辑（Value / PCB Footprint / MPN 等）
  - 原理图 BOM 与 Allegro 网表双向差异对比
  - 原理图 PDF 智能导出
- [ ] **动态铜皮（Add Dynamic Shape）维护修复**
  - 完成 `add_dyn_shape.il` 稳定性修复并重新在首页启用入口
- [ ] **应用体验与工程化**
  - 补充真实运行界面截图 / GIF 演示到仓库与官网
  - `Frontend/src-tauri/src/commands.rs` 模块化拆分（参见 `Frontend/docs/commands.rs 全面架构重构计划.md`）
