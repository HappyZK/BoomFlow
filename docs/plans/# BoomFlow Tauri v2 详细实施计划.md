# BoomFlow Tauri v2 详细实施计划

## 摘要

在 Frontend 原地将 Electron 桌面运行时替换为 Tauri v2，首个可交付版本覆盖 CAD 核心链路，不保留双壳并行。整包 OTA 放到  
 第二阶段，首版先确保开发、打包、安装、核心功能和降级行为稳定。

正式开发时采用“主线程集成 + 子任务并行”的方式推进，优先并行那些写入范围清晰、不会互相踩踏的模块。

## 实施拆解

### 1. Tauri 底座与构建链路

- 在 Frontend 接入 src-tauri/，建立 Tauri v2 基础配置、Windows 打包配置、Vite 对接和开发脚本。
- 替换现有 dev:electron、build:electron:\* 脚本为 Tauri 对应脚本；保留纯前端 vite 预览能力。
- 让 Tauri 能正确访问打包后的 dist/ 和 ../Cadence 资源，明确开发态与生产态的资源定位逻辑。
- 首版不接 OTA，只保证本地开发、构建、安装包可用。  


### 2. 桌面接口适配层

- 保持 Frontend/src/features/boomflow/api/boomflow-api.ts 作为前端唯一桌面接口入口。
- 将其底层从 window.boomflowApi / Electron preload 切换为 Tauri invoke 与事件订阅。
- 兼容现有错误消费方式，保留结构化错误对象，避免前端业务层大面积改写。
- 对首版暂缓功能提供统一降级实现，而不是让页面直接报未定义错误。  


### 3. 平台基础能力迁移

- 迁移设置读写、窗口控制、文件/目录选择、临时 BMP 写入。
- 重写系统发现逻辑：注册表查询、PowerShell 调用、进程检测、字体枚举。

### 4. Allegro / Capture bridge 迁移

- 重写 TCP bridge 通讯层，覆盖状态探测、ping、命令执行、超时控制和文本结果解析。
- 先完成最小链路：Allegro ping、Capture ping、bridge status。
- 再迁移依赖 bridge 的核心命令入口，让上层功能复用新的 Tauri command。
- 保留现有日志事件语义，前端已有日志面板和状态轮询逻辑尽量不变。

### 5. CAD 核心命令迁移

- 优先迁移首版必须功能：
  - 安装流程
  - Silk
  - Auto Via
  - Dyn Shape
  - Create Pad
  - Symbol/Footprint 生成
  - Capture BOM / reannotate
- 命令迁移时沿用当前参数形状和返回结构，避免 UI 层同步重构。
- 对依赖本地文件生成的命令，重点验证输出路径、文件存在性和错误提示。
- 非核心功能如 AI 识图、外部搜索、组件下载缓存先不迁，前端改为禁用或提示“首版未支持”。

### 6. 删除 Electron 运行时

- 在 Tauri 核心链路稳定后，移除 Electron 入口脚本、preload、打包脚本和运行时依赖。
- 保留旧 Electron 代码一小段过渡期作为参考可以接受，但不再参与构建与启动。
- 更新 README 和开发文档，统一新的启动、构建、安装说明。

- 明确废弃资源 OTA 脚本、CI 和文档，不做兼容迁移。
- 接入 Tauri 整包更新能力，定义更新源、签名、检查/下载/应用/重启流程。
- 重写原有 resource-update:\* 前端语义为整包更新语义；首版之前这些接口先返回未启用状态。
- 补齐 CI / 发布流程与 Windows 安装分发说明。

## 子任务并行策略

- 子任务 1：Tauri 底座、脚本、打包与资源接入
- 子任务 2：boomflowApi 适配层与前端降级策略
- 主线程：接口清单梳理、命令契约冻结、集成约束定义

### 并行批次 B

- 子任务 1：系统发现与公共平台工具
- 子任务 2：Allegro/Capture bridge 层
- 主线程：把上层业务命令逐步挂接到新 command 体系

### 并行批次 C

- 子任务 1：Allegro 侧 CAD 核心命令
- 子任务 2：Capture BOM / reannotate / symbol 相关命令
- 主线程：集成测试、前端回归、Electron 清理

### 串行保留给主线程

- 命令命名与返回结构最终定稿
- 写入路径冲突处理
- 跨模块集成
- 发布链路与 OTA 方案落地
- 最终回归和风险判断

## 测试计划

- 开发基础：
  - Windows 打包成功
- 平台能力：
  - 设置保存/读取
  - 文件选择、目录选择、BMP 临时写入
  - 注册表发现、进程检测、字体查询
- Bridge：
  - Allegro bridge ping / status
  - Capture bridge ping / status
  - 超时与异常提示
- CAD 核心：
  - Footprint / Symbol 生成
  - Capture BOM / reannotate
- 降级行为：
  - AI、外部搜索、更新入口在首版有清晰禁用或提示
- 第二阶段：
  - 整包更新检查、下载、应用、重启验证

## 关键接口与默认决策

- 前端继续只依赖 boomflowApi，不直接碰 Tauri API。
- boomflowApi 方法名尽量不变；必要变更只允许集中发生在接口适配层。
- 首版不做资源 OTA，resource-update:\* 接口先返回未启用/未支持状态。
- 首版不迁 AI 识图、外部元件搜索、组件下载缓存。
- 仓库结构不拆分，在 Frontend 原地改造。
- 正式开发时允许使用子任务并行协同，但只拆分边界明确的工作，不并行修改同一块核心写入区域。
