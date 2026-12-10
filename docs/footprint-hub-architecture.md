# Footprint Hub（封装工作台）架构与工程记录

日期：2026-12-11  
基线版本：BoomFlow `v0.3.9`（不改变版本号，不触发 Release）

## 1. 功能定位与边界

封装工作台（`footprint-hub`）面向本地 Cadence Allegro `.dra` / `.psm` / `.pad` 封装库的**高频浏览、核对、体检与轻量批处理**，**明确不做参数化建库**（复杂建库仍交回 Allegro 自身编辑器）。

核心模块涵盖四块能力：
1. **本地封装库浏览与 2D Canvas 检视**：自动解析 `pcbenv/env` 中的 `psmpath` / `padpath`（含链式引用与引号路径），支持 `.dra` / `.psm` 配对、过期状态识别、增量磁盘缓存、矢量缩略图、按尺寸 / 引脚数 / 估算间距 / 贴装类型 / 源文件状态 / 异常状态筛选与排序；2D Canvas 支持缩放平移、顶底层镜像、分层显隐、钢网斜线填充、钻孔与槽孔绘制、引脚点选/悬停检查、吸附引脚测距以及 `mm` / `mil` 切换。
2. **Datasheet 叠图核对与双封装 Visual Diff**：支持 `Ctrl+V` 剪贴板粘贴、拖拽或选择截图叠图（透明度、旋转、镜像、拖动、两点图像到焊盘 / 两点图像到实测距离标定）；支持双封装可视化对比（`origin` / `center` / `pin1` 对齐、容差阈值、相似名称推荐、可点击差异清单）。
3. **全库健康体检与静默编译**：提供 12 项可点击审计规则、丝印压焊盘 AABB 重叠检测、孤立 `.pad` 识别，以及单条/批量静默 `.dra` → `.psm` 编译。
4. **轻量单封装编辑队列与批量规范化**：支持单个 `.dra` 的引脚与文本编辑队列（改动前自动备份到 `.boomflow_backup/`，可选同步编译 `.psm`）、通过已连接桥接执行 `axlRefreshSymbol` 刷新到当前打开的 `.brd`、外部用 Allegro 打开或定位到资源管理器，以及多 `.dra` 批量规范化处理。

## 2. 三级执行引擎与生命周期调度

为兼顾读取速度、无 GUI 可用性与本机 Allegro 会话稳定性，封装几何导出采用**三级回退**：

1. **Tier 1 — 复用已连接的 Allegro GUI 桥接**（仅适用于纯 `.psm` 及配对且未过期的 `.dra+.psm`，且非强制重读 `force`）：
   - 通过 [bridge.rs](../Frontend/src-tauri/src/bridge.rs) 的 `candidate_allegro_layout_ports()` 筛选活跃 TCP 桥接端口：优先当前选中端口，显式排除 `.dra` / `.bsm` / `.fsm` / `.ssm` / `.osm` 等符号编辑器会话，避免多会话场景因 `SESSION_AMBIGUOUS` 阻塞。
   - 通过 `allegro_expression_on_port()` 直接向候选端口派发脚本；按 SHA-256 前 12 位版本号将公共 SKILL 库缓存至 `%TEMP%\boomflow_bfh_lib_<ver>.il`，通过 `bfh_libVersion` 避免重复 `load`。
   - **板级安全约束**：
     - 进入导出前再次校验 `axlDesignType(nil) == "LAYOUT"` 与 `axlOKToProceed()`，避免在符号编辑器中误调或打断交互命令。
     - **绝不修改**用户当前板子的单位（`bfh_toMm()` 动态按当前板单位换算）。
     - 预先收集 `axlDBGetDesign()->symdefs` 构建大写哈希表；凡板内已存在同名封装直接输出 `SKIP`，交回无头引擎读取磁盘最新 `.psm`，既不读到板内旧副本，也不触碰已有定义。
     - 每次 `axlLoadSymbol("package" stem)` 导出后，优先通过 `axlDBTransactionStart()` / `axlDBTransactionRollback()` 回滚事务（不可用或失败时再校验 `axlDBIsId` 且 `null(sd->instances)` 后调用 `axlDeleteObject`）。
     - 导出主体包在 `errset` 内，结束后无条件恢复原始 `padpath` / `psmpath`（原值为 `nil` 时调用 `axlUnsetVariable`）。
   - 批量索引时在 GUI 侧按每批 25 个封装切分并响应取消标记，避免长时间阻塞 Allegro 交互界面；详情单点读取会在获取 `allegro_lock` 之前先尝试 GUI 桥接，避免等待后台无头预热锁。

2. **Tier 2 — 常驻无头 Allegro Worker（`WarmAllegroWorker`）**（未开启“加密可见模式”时默认启用）：
   - 定义于 [allegro_builder.rs](../Frontend/src-tauri/src/lcsc/allegro_builder.rs)，独立 `HOME` 隔离环境，复用 `seed_isolated_pcbenv_and_plan()` 与 `LAST_GOOD_LAUNCH_SPECS`（按 `vis:<exe>` / `nogui:<exe>` 记住上次通过 license 校验的启动参数组合，减少重复失败探测）。
   - **零轮询中转通信**：[main.rs](../Frontend/src-tauri/src/main.rs) 在初始化 Tauri 与单实例锁之前拦截 `--bfh-worker-relay <addr> <token>`，通过本地回环 `127.0.0.1:<ephemeral_port>`（带随机 UUID token 鉴权）双向转发 stdin/stdout，供 SKILL 使用同步 `ipcBeginProcess` + `ipcReadProcess(cid 2)` + `ipcWriteProcess` 阻塞等待任务（空闲零轮询、无额外外部二进制依赖）。若 `cdsServIpc` 不可用导致 IPC 启动失败，脚本自动降级为 `next_job.txt` / `done_<id>.flag` + `axlSleep(1)` 文件轮询。
   - **防阻塞与防串态**：
     - 子进程 `stdout` / `stderr` 重定向到临时目录日志文件，避免长驻期间管道缓冲区写满死锁。
     - 启动时预加载一次 `SKILL_COMMON_LIB`，设置单位为 `millimeters 3` 并保存临时空板 `blank.brd`。
     - 通过 `bfh_lastPadKey` / `bfh_lastPsmKey` 跨任务缓存 `padpath` / `psmpath`，仅在路径变化时调用 `axlSetVariable`，消除每次打开重扫数千文件的开销。
     - 每次执行 `.psm` 任务前调用 `bfh_ensureLayoutBoard()`：若前一任务打开过 `.dra`（切入 `SYMBOL` 模式）或累计导出满 200 个 `.psm`，自动重新打开 `blank.brd` 切回 `LAYOUT` 模式。
     - 每次导完 `.psm` 立即删除未被引用的临时 `symdef`，防止本地重编译 `.psm` 后读到 worker 内存中的旧定义。
   - **生命周期与防泄漏**：
     - 进入 [footprint-hub-view.tsx](../Frontend/src/features/boomflow/views/footprint-hub/footprint-hub-view.tsx) 时立即调用 `footprint_hub_warmup_worker`（与目录扫描并行）：若已存在可用 GUI `LAYOUT` 会话则直接复用并上报 `gui_bridge`，不额外冷启动；否则后台静默拉起 worker 并上报 `warming` → `warm_worker`。
     - 离开封装管理器时经 `350 ms` 模块级防抖定时器调用 `footprint_hub_shutdown_worker`（避免开发态 React StrictMode 双挂载误杀刚启动的 worker）；通过 `worker_wanted` + `worker_gen` 原子代次立即中止尚在启动中的预热任务。
     - 点击“在 Allegro 中打开”（`footprint_hub_open_in_allegro`）前同步关闭后台 worker，释放单机 license 并避免界面配置竞争。
     - 在 [lib.rs](../Frontend/src-tauri/src/lib.rs) 的 `RunEvent::Exit` 中同步调用 `shutdown_worker_sync()`。
     - Windows 下挂载 `KillOnCloseJob`（`JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE`），主进程异常终止时由内核直接回收无头子进程，避免残留孤儿进程占用 license。
   - **无死锁锁序**：全链路严格遵循 `allegro_lock` → `warm_worker` → `ALLEGRO_UI_GUARD_LOCK` 单调顺序。

3. **Tier 3 — 单次受守护批处理回退**：
   - 在加密可见模式（`encryptedEnvMode = true`，避免常驻可见窗口）或常驻 worker 启动/执行/回执异常时，先回收异常 worker，再透明回退至 `run_allegro_script_batch()`。

## 3. 多级缓存与索引性能优化

- **为什么早期点击“已索引”封装仍显示加载提示**：排查缓存目录 `index_v1.json` 与 `details/*.json` 后确认缓存本身并未失配（`mismatches=0, missing_detail=0`），耗时与误提示来自四点：
  1. 后端 `footprint_hub_get_detail` 每次读 JSON 前都会执行 `build_scan_result` 重扫数千个网盘与标准库文件（且 pad 目录重复遍历两次）。
  2. 前端原详情缓存放在组件 `useRef` 中，切出页面即销毁。
  3. 遮罩在 `0 ms` 立即弹出且文案固定写死为无头读取。
  4. 带 `loadError` 的条目点击时未短路，重复触发无头 Allegro。
- **已落地的缓存与读取优化**：
  - **后端**：新增受 `index_v1.json` mtime 校验的内存索引 `MEM_INDEX_CACHE` 与按 `$CDSROOT` 缓存的标准焊盘名 `STD_PAD_CACHE`；去除 `build_scan_result` 中重复的 `collect_pad_files` 遍历；扫描跳过 `#*` 与 `autosave *` 临时/同步冲突文件；`footprint_hub_get_detail` 顶部增加 O(1) 快路径（直接比对 `source_path` 的 `size` / `mtime_ms`，命中后立即返回缓存 `load_error` 或读取 `details/<detail_key>.json`）。
  - **批量导出**：配对且未过期的 `.dra+.psm`（非强制刷新）优先走 `.psm` 单空板 `axlLoadSymbol` 快路径，失败项自动回退 `.dra` 列表；`.dra` 使用 `axlOpenDesignForBatch(draPath "wfl")`（失败回退 `"wf"`）禁用 `.lck` 锁文件创建，降低同步盘开销；批量索引时关闭 `paramTextBlock:1..64` 遍历与 `axlText2Lines` 矢量笔画导出（单条详情导出与强制刷新保留完整信息）；默认批大小提高至 `80`，每完成一批即落盘并推送 `phase: "chunk"` 事件供前端渐进刷新缩略图。
  - **前端**：模块级 80 条 LRU 缓存 `MODULE_DETAIL_CACHE`（按 `${id}:${mtime}:${size}` 键控，切页保留）；`loadSeqRef` 丢弃过期异步响应；已缓存 `loadError` 直接短路；预期命中缓存时延迟 `120 ms` 再展示 spinner；按实时引擎状态区分加载文案（本地缓存 / Allegro GUI / 常驻无头引擎 / 按需解析）。

## 4. Allegro Qt 界面布局保护（`AllegroUiStateGuard`）

- **问题现象与根因**：Allegro SPB 17.2 在 `-nographic` 无头模式下初始化/退出 Qt 隐藏主窗口时，会覆写 `HKCU\Software\Cadence Design Systems\17.2\{adlayout,symbol}` 的停靠面板可见标记（例如由 `0` 改为 `2`），导致后续交互式打开 Allegro 时左右功能面板消失。
- **防护机制**（[allegro_builder.rs](../Frontend/src-tauri/src/lcsc/allegro_builder.rs)）：
  - 全局互斥锁 `ALLEGRO_UI_GUARD_LOCK` 串行保护无头快照区间；递归深度提升至 8，同时记录空键与子键清单，恢复时同步删除无头进程新增的值与子键；一并备份与恢复 `pcbenv/allegro.ini` 与 `allegro.geo`。
  - 启动前原子写入崩溃恢复文件 `%TEMP%\boomflow_allegro_ui_guard_pending.json`，正常退出时在 `Drop` 中恢复并删除，异常退出后在下一次 `capture()` 及应用启动 `setup()` 中通过 `recover_pending_allegro_ui_state()` 自动修复。
  - 对常驻无头 worker，在**启动、每次任务执行、关闭**三个短窗口内分别重新采样并立即恢复（空闲期间不持锁、注册表始终保持干净；关闭前重新采样，避免覆盖期间用户在独立 GUI 中修改并保存的布局）。
- **注意事项**：本地排查与开发调试时，**禁止**脱离 `AllegroUiStateGuard` 直接在终端裸跑针对真实 `HKCU` / `HOME` 的 `allegro.exe -nographic`。

## 5. Cadence Allegro SPB 17.2 SKILL 实测坑点备忘

1. **`axlOpenDesignForBatch` 打开模式**：SPB 17.2 本地文档（`14dsnctl.html`）明确说明 `"r"` 模式不受支持；无确认丢弃旧设计且禁用 `.lck` 文件锁的官方模式为 `"wfl"`（脚本内兼容回退 `"wf"`）。
2. **`axlLoadSymbol("package" stem)` 的上下文与缓存语义**（`03dbcre8.html`）：
   - 仅在 `LAYOUT`（`.brd` / `.mcm` / `.mdd`）域可用，在 `SYMBOL`（`.dra`）编辑器中仅支持 shape 与 mechanical symbol。
   - 若当前数据库已存在同名 `symdef`，会直接返回数据库内已有定义而非重读磁盘 `.psm`。
3. **焊盘 `pad->figure` 坐标系差异**：从加载的 `.psm` `symdef->pins` 读取为**引脚局部坐标**；从打开的 `.dra` `design->pins` 读取为**世界绝对坐标**（含 `pin->xy`），导出 `.dra` 时需 `subtractPinXy = t`。
4. **焊盘形状方向**：`pad->figureName` 对竖向长圆焊盘仍可能返回 `"OBLONG_X"`，几何渲染统一解析 `pad->figure` 的 `r_path`（使用 `axlPathSegGetEndPoint` / `axlPathSegGetArcCenter` / `axlPathSegGetArcClockwise` / `axlPathSegGetWidth`，不使用在 17.2 中返回 `nil` 的 `axlPathSegGet`）。
5. **打开 `.dra` 的图形收集**：`design->shapes` 仅包含 etch 形状，需先 `axlVisibleDesign(t)` + `axlSetFindFilter` + `axlAddSelectAll()` 收集完整图形。
6. **引脚改号**：SPB 17.2 直接赋值 `pin->number = "..."` 会静默失效，需 `axlDeleteObject` 后调用 `axlDBCreatePin` 搭配 `make_axlPinText` / `make_axlTextOrientation` 重建。
7. **原点偏移方向**：`axlDBChangeDesignOrigin` 按传入向量平移坐标，将 `(ox, oy)` 移至 `(0, 0)` 需传 `list(-ox -oy)` 并调用 `axlDBRefreshId(nil)`。
8. **无头退出与保存**：`axlNewDesign` 在 17.2 未定义，退出前需调用 `axlKillDesign()` 再 `exit` 防止脏状态阻塞确认框；`axlSaveDesign` 不应传非法 `?mode "n"`。
9. **实心圆形路径渲染**：极性圆点常表示为 `width ≈ 2 * radius` 的圆路径，前端识别 `w >= r * 1.9` 按半径 `r + w / 2` 绘制实心圆盘，避免星芒伪影。
10. **借鉴 `exportJson.il`**：复用 `axlText2Lines`、`DONUT` 焊盘处理与流式写出 JSON 行的做法。

## 6. 主要文件清单与接口

### 后端（Rust）
- [footprint_hub.rs](../Frontend/src-tauri/src/footprint_hub.rs)：封装工作台核心逻辑、三级导出调度、内存/磁盘缓存、体检与编辑 SKILL 生成及 14 个 Tauri 命令：
  - `footprint_hub_warmup_worker`、`footprint_hub_shutdown_worker`
  - `footprint_hub_detect_dirs`、`footprint_hub_scan`、`footprint_hub_clear_cache`、`footprint_hub_cancel_index`
  - `footprint_hub_index_batch`、`footprint_hub_get_detail`
  - `footprint_hub_compile_psm`、`footprint_hub_batch_normalize`、`footprint_hub_edit_dra`
  - `footprint_hub_open_in_allegro`、`footprint_hub_reveal_in_explorer`、`footprint_hub_refresh_in_board`
  - 事件：`footprint-hub:progress`、`footprint-hub:engine`
- [allegro_builder.rs](../Frontend/src-tauri/src/lcsc/allegro_builder.rs)：`run_allegro_script_batch`、`LAST_GOOD_LAUNCH_SPECS`、加固后的 `AllegroUiStateGuard` 与启动恢复函数 `recover_pending_allegro_ui_state` / `wait_for_allegro_ui_guard`、`run_worker_relay`、`KillOnCloseJob`、`WarmAllegroWorker`。
- [bridge.rs](../Frontend/src-tauri/src/bridge.rs)：`candidate_allegro_layout_ports()` 与 `allegro_expression_on_port()`。
- [main.rs](../Frontend/src-tauri/src/main.rs)：`--bfh-worker-relay <addr> <token>` 早期中转入口。
- [lib.rs](../Frontend/src-tauri/src/lib.rs)：注册 `FootprintHubState`、14 个命令、启动恢复钩子与 `RunEvent::Exit` 关闭常驻 worker。

### 前端（React / TypeScript）
- [footprint-hub/](../Frontend/src/features/boomflow/views/footprint-hub/)：`footprint-hub-view.tsx`、`footprint-canvas.tsx`、`geometry.ts`、`thumbnail-card.tsx`、`audit-panel.tsx`、`edit-batch-panel.tsx`、`dirs-dialog.tsx`。
- 接入文件：[types.ts](../Frontend/src/features/boomflow/types.ts)、[boomflow-api.ts](../Frontend/src/features/boomflow/api/boomflow-api.ts)、[constants.ts](../Frontend/src/features/boomflow/constants.ts)、[app-content.tsx](../Frontend/src/features/boomflow/views/app-content.tsx)、[home-view.tsx](../Frontend/src/features/boomflow/views/home-view.tsx)、[zh/constants.json](../Frontend/src/i18n/locales/zh/constants.json)、[en/constants.json](../Frontend/src/i18n/locales/en/constants.json)。

## 7. 已知验证范围与后续待实测项

- **已通过静态与单元测试**：
  - `npm --prefix Frontend run build`（`tsc -b && vite build` 通过）。
  - `cargo test --manifest-path Frontend/src-tauri/Cargo.toml --lib` 覆盖 `footprint_hub`（含 GUI/worker/批处理三套生成 SKILL 括号平衡）及 `allegro_builder`（`kill_on_close_job_layout_and_create`、`warm_worker_boot_skill_parens_balanced`、`ui_snapshot_restores_modified_deleted_and_extra_registry_and_files`），7/7 通过。
  - `cargo check --manifest-path Frontend/src-tauri/Cargo.toml --bin boomflow` 通过（0 警告）。
- **待在实际环境中手测确认**：
  - 重启 BoomFlow 后进入封装管理器：确认无 GUI 时自动后台预热并切换至“后台就绪”，开着 `.brd` 且连接桥接时直接显示“GUI 桥接”。
  - 离开封装管理器与退出 BoomFlow 后，确认后台无头 `allegro.exe` 已退出且交互式 Allegro 左右停靠面板完整保留。
  - 实测 GUI 桥接与常驻无头 worker 在单点未索引封装、`.dra` 切 `.psm` 混读及大批量冷建索引下的表现。
