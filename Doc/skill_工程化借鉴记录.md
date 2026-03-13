# SKILL 工程化借鉴记录（暂不实施）

- 记录日期：2026-03-03
- 参考文章：https://mp.weixin.qq.com/s/j17zO09pmMBPUqB28yNoJQ
- 当前决策：先不改动代码，后续在后端重构窗口统一推进。

## 1. 文章核心观点（提炼）

- `load()` 适合核心逻辑，遇错立即停止（fail-fast）。
- `loadi()` 适合环境配置/UI 初始化，允许容错继续加载。
- 单一入口文件（如 `.cdsinit` / `allegro.ilinit`）应只负责引导，不承载全部业务。
- 建议引入模块化 `import` 封装：路径解析 + 已加载缓存 + 可选强制 reload。

## 2. 与 BoomSkill 当前工程的对照

- 当前安装入口直接加载单文件：`install.scr`。
- 当前安装逻辑会向 `allegro.ilinit` 追加 `load(...)`：`Cadence/allegro/boomskill_bridge.il:556`、`Cadence/allegro/boomskill_bridge.il:562`。
- Electron 侧执行脚本时也会拼接 `load(...)`：`Frontend/electron/main.cjs:1748`、`Frontend/electron/main.cjs:1788`。
- SKILL 主文件体量较大（单文件维护成本高）：`Cadence/allegro/boomskill_bridge.il`（3334 行）。
- 包管理功能已有 UI/IPC 入口，但 SKILL 侧仍是占位实现：`Cadence/allegro/boomskill_bridge.il:3314`、`Cadence/allegro/boomskill_bridge.il:3322`。

## 3. 可借鉴方向（后续优化）

- 拆分为 `bootstrap` + `modules` 架构。
- 引入 `boomskill_import()`，统一模块加载与防重。
- 约定模块目录（示例）：`Cadence/modules/utils`、`Cadence/modules/tools`、`Cadence/modules/ui`。
- 明确加载策略：核心模块默认 `load`，配置/UI 初始化模块按需 `loadi`。
- 为包管理补充元数据协议（包 ID、版本、依赖、入口文件）。

## 4. 为什么现在不改

- 当前阶段优先保证现有功能稳定（尤其 Electron 与 Allegro 桥接链路）。
- 入口加载链路改动风险高，容易影响现网使用与安装流程。
- 目前缺少覆盖模块加载行为的自动化回归测试，立即重构性价比不高。

## 5. 后续实施草案（草案版）

- [ ] 第 1 步：新增 `bootstrap`，保持现行为不变，仅把入口收敛到一处。
- [ ] 第 2 步：实现 `boomskill_import()`（含缓存与 `?reload`），先迁移低风险工具模块。
- [ ] 第 3 步：逐步拆分 `boomskill_bridge.il`，按工具域迁移并保留兼容层。
- [ ] 第 4 步：落地包管理后端（替换当前占位函数），与前端 Package Manager 联通。
- [ ] 第 5 步：补齐回归脚本，验证安装、启动、桥接调用、模块重载四条主链路。

## 6. 触发重启优化的时机

- Package Manager 从“占位”转为正式开发时。
- `boomskill_bridge.il` 再次出现大规模功能叠加时。
- 需要跨项目复用 SKILL 模块、并出现明显重复 `load` 维护成本时。
