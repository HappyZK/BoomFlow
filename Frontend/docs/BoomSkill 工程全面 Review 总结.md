BoomSkill 工程全面 Review 总结
经过对整个工程（Frontend/Backend/Bridge/Build）的深入审查，以下是按优先级分类的修改建议：

一、架构级问题（CRITICAL）
1. electron/main.cjs 巨型文件（3300+ 行）
该文件承担了所有职责：IPC 处理、桥接通信、进程发现、安装逻辑、资源更新等。

建议： 拆分为 4-5 个模块：

allegro-bridge.cjs — Allegro 相关逻辑
capture-bridge.cjs — Capture 相关逻辑
process-discovery.cjs — 可执行文件/进程发现
ipc-handlers.cjs — IPC 端点定义
bridge-probes.cjs — 桥接状态探测
2. App.tsx 严重的 Prop Drilling（45+ 个 props）
根组件管理了所有状态（表单、silk、bridge、日志、资源更新等），通过 props 层层传递。

建议： 引入状态管理方案（Zustand 或 Context API），按领域拆分：

useSilkStore — 丝印工具状态
useFormStore — 表单/设置状态
useBridgeStore — 桥接状态
3. Allegro/Capture 大量重复代码
main.cjs 中 probeAllegroBridge vs probeCaptureBridge、isAllegroProcessRunning vs isCaptureProcessRunning、discoverAllegroExecutables vs discoverCaptureExecutables 等函数高度雷同（95% 相同）。

建议： 抽象为工厂函数或高阶函数，可消除 400+ 行重复代码。

二、安全问题（HIGH）
#	问题	位置	建议
1	SKILL 代码注入 — evalstring() 直接执行 TCP 传入的命令，无白名单/沙箱	boomskill_bridge.il:307	增加命令白名单校验
2	TCP 桥接无认证 — 本机任何进程可连接 8330 端口执行命令	tcp_bridge_server.js:110	增加 token 认证或进程校验
3	Tcl 路径注入 — Capture 自动加载脚本中路径转义不足	main.cjs buildCaptureAutoloadScript	使用 Tcl 安全转义机制
4	OTA 下载无 HTTPS 强制 — resource-updater.cjs 的 fetch 未校验协议	resource-updater.cjs	强制要求 HTTPS 协议
5	Admin Token 时序攻击 — 使用 === 比较 token	router.go:69	改用 subtle.ConstantTimeCompare()
6	npm 4 个 HIGH 漏洞 — 传递依赖 hono、tar 等存在已知漏洞	package.json	升级受影响的依赖
三、代码质量问题（MEDIUM）
1. 缺少 Error Boundary
整个 React 应用没有 ErrorBoundary，任何子组件抛错会导致整个 App 白屏。

建议： 在根级和 View 级别增加 ErrorBoundary 组件。

2. View 组件大量重复模式
auto-via-view.tsx、add-dyn-shape-view.tsx、export-symbol-view.tsx 等 5+ 个 View 存在重复的：

error/success 状态管理模式
isInteractionLocked 计算
mountedRef + loadingRef 并发控制
Alert UI 结构
建议： 抽取 useAsyncAction() hook 和 ToolViewTemplate 通用组件。

3. 类型安全缺陷
BridgeCommandResult 使用 [key: string]: unknown 过于宽松
FontStyleValue 允许 string | FontStyleToggle[] | null | undefined 四种类型，语义不清
4. Hook 反模式
use-bmp-preview.ts 依赖整个 silk 对象导致不必要的重渲染
用 mountedRef 防止异步更新已过时，应改用 AbortController
useCallback 包裹简单 handler 是反优化
5. 事件监听器泄漏
main.cjs 中 runPowershellScript、queryProcessListByImageName、querySystemFontFamilies 等函数使用 .on() 注册监听器但未显式移除。

建议： 改用 .once() 或在 finish 回调中显式 removeListener。

四、后端问题（MEDIUM）
#	问题	建议
1	writeJSONAtomic 用 time.Now().UnixNano() 做临时文件名，并发场景不安全	改用 crypto/rand 或 UUID
2	Upload checksum 失败时临时文件未清理，可被利用耗尽磁盘	失败时主动 os.Remove
3	YAML manifest 解析无深度/大小限制，存在 DoS 风险	增加大小限制和结构校验
4	文件权限统一 0o644，共享系统上敏感文件可被读取	敏感文件用 0o600
五、构建与工程化（LOW-MEDIUM）
#	问题	建议
1	5 个图标库全量打包（lucide、hugeicons、tabler、phosphor、remixicon）	精简至 1-2 个，或按需加载
2	缺少 clean、type-check、format 等 npm scripts	补充常用开发脚本
3	CI 硬编码 Node 20，无 .nvmrc	增加 .nvmrc + engine-strict
4	构建脚本硬编码 Windows 路径（..\\Code）	使用 path.join 跨平台路径
5	缺少 .editorconfig、.npmrc	统一团队开发配置
6	electron-updater 等包已安装但未声明在 package.json	清理或正式声明
六、优先级行动路线图

Phase 1 — 安全加固（立即）
  ├─ TCP 桥接增加认证机制
  ├─ evalstring 增加命令白名单
  ├─ OTA 下载强制 HTTPS
  └─ 修复 npm 已知漏洞

Phase 2 — 架构重构（近期）
  ├─ main.cjs 拆分为 4-5 个模块
  ├─ 引入 Zustand 替代 prop drilling
  ├─ 增加 Error Boundary
  └─ Allegro/Capture 逻辑去重

Phase 3 — 代码质量（中期）
  ├─ 抽取 View 通用模式（hook + template）
  ├─ 修复事件监听器泄漏
  ├─ 收紧 TypeScript 类型
  └─ 用 AbortController 替换 mountedRef

Phase 4 — 工程化完善（后续）
  ├─ 精简图标库
  ├─ 补充构建脚本和 lint 规则
  ├─ 增加 .nvmrc / .editorconfig
  └─ 后端补充安全测试用例
总体来看，这是一个功能完整、架构思路清晰的项目。核心问题集中在 main.cjs 过于庞大 和 前端状态管理缺乏抽象，安全方面 TCP 桥接认证是最需要优先处理的。建议按上述路线图分阶段推进。