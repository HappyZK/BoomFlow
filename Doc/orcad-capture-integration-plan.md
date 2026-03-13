# OrCAD Capture 工具集成方案

## Context

BoomSkill 当前通过 SKILL + TCP Bridge 架构与 Cadence Allegro PCB Designer 通信，已实现 7 个 PCB 工具。用户需要新增 **OrCAD Capture（原理图编辑器）** 支持，实现 4 个工具：

1. **BOM 导出/管理** — 从原理图提取物料清单
2. **批量修改属性** — 批量修改元器件属性（Reference、Value、Footprint、自定义属性）
3. **原理图检查/DRC** — 自动化原理图设计规则检查
4. **元器件库管理** — 管理 .olb 库文件，导入/导出符号

**核心挑战**：OrCAD Capture 使用 **TCL**（非 SKILL）脚本，且**没有内建外部 IPC 接口**。需要新建一套完整的 TCL Bridge 通信层。

---

## 架构总览

```
                        ┌─────────────────────────────────────────┐
                        │          Electron Main Process          │
                        │                                         │
  React UI ──IPC──>     │  ┌─────────────┐  ┌──────────────────┐  │
                        │  │ Allegro IPC  │  │ Capture IPC      │  │
                        │  │ handlers     │  │ handlers (NEW)   │  │
                        │  └──────┬───────┘  └────────┬─────────┘  │
                        └─────────┼──────────────────┼────────────┘
                                  │                  │
                          TCP:12345              TCP:12346
                                  │                  │
                        ┌─────────┴───┐    ┌────────┴────────┐
                        │ tcp_bridge  │    │ capture_bridge   │
                        │ _server.js  │    │ _server.js (NEW) │
                        └──────┬──────┘    └────────┬────────┘
                               │                    │
                          Allegro SKILL        OrCAD Capture TCL
                          (ipcBeginProcess)    (TCL socket server)
```

**两种 Bridge 的关键区别**：
- Allegro Bridge：由 SKILL 通过 `ipcBeginProcess()` 启动 Node.js 子进程，SKILL 主动管理
- Capture Bridge：由 TCL 在 Capture 内启动 socket server，或者由 Electron 管理一个 Node.js 中继进程

---

## 阶段一：Capture TCL Bridge 通信层

### 方案选型：TCL Socket Server（在 Capture 内部运行）

OrCAD Capture 不支持无头/批处理模式，所有 TCL 必须在 Capture GUI 内执行。采用以下方案：

1. 在 Capture 内加载一个 **TCL socket server 脚本**，监听 TCP 端口
2. Electron 直接连接到这个 TCP 端口，发送 JSON 命令
3. TCL server 解析 JSON、执行 TCL 命令、返回 JSON 结果

### 文件清单

#### 1.1 `Cadence/capture/capture_bridge.tcl`（核心 TCL Bridge 脚本）

功能：
- 在 Capture Command Window 中 `source` 加载
- 启动 TCP socket server（默认端口 12346）
- 接收 JSON 格式请求：`{"id":"xxx","command":"proc_name","params":{...}}`
- 路由到对应 TCL 处理函数
- 返回 JSON 响应：`{"id":"xxx","status":"OK","result":{...}}` 或 `{"id":"xxx","error":"CODE","message":"..."}`
- 写 bridge.ready 文件到 `%TEMP%/boomskill_capture_bridge/bridge.ready`，内容 `ready tcp 12346`

核心结构：
```tcl
namespace eval ::BoomSkill {
    variable bridgePort 12346
    variable bridgeSocket ""
    variable pendingRequests [dict create]
    variable bridgeReadyDir ""

    proc startBridge {{port 12346}} {
        variable bridgePort $port
        variable bridgeSocket
        set bridgeSocket [socket -server [namespace code acceptClient] $port]
        writeBridgeReady $port
        puts "BoomSkill Capture Bridge started on port $port"
    }

    proc acceptClient {sock addr port} {
        fconfigure $sock -buffering line -translation lf -encoding utf-8
        fileevent $sock readable [namespace code [list handleClient $sock]]
    }

    proc handleClient {sock} {
        if {[eof $sock]} { close $sock; return }
        if {[gets $sock line] < 0} return
        # Parse JSON line, dispatch command, send JSON response
        set request [parseJson $line]
        set id [dict get $request id]
        set command [dict get $request command]
        set params [dict getdef $request params {}]

        set result [dispatchCommand $command $params]
        set response [buildJsonResponse $id $result]
        puts $sock $response
        flush $sock
    }

    proc dispatchCommand {command params} {
        # Route to specific handler procedures
        switch -exact $command {
            "getBomData"         { return [getBomData $params] }
            "setProperties"      { return [setProperties $params] }
            "runDrc"             { return [runDrc $params] }
            "getLibraryInfo"     { return [getLibraryInfo $params] }
            "getDesignInfo"      { return [getDesignInfo $params] }
            "exportBom"          { return [exportBom $params] }
            "getPartProperties"  { return [getPartProperties $params] }
            "batchSetProperties" { return [batchSetProperties $params] }
            "getLibParts"        { return [getLibParts $params] }
            "exportSymbols"      { return [exportSymbols $params] }
            "ping"               { return [dict create status "OK" result "pong"] }
            default              { return [dict create error "UNKNOWN_COMMAND" message "Unknown: $command"] }
        }
    }

    proc writeBridgeReady {port} {
        variable bridgeReadyDir
        set tmpDir [file join [getTempDir] "boomskill_capture_bridge"]
        file mkdir $tmpDir
        set bridgeReadyDir $tmpDir
        set f [open [file join $tmpDir "bridge.ready"] w]
        puts $f "ready tcp $port"
        close $f
    }

    proc getTempDir {} {
        if {[info exists ::env(TEMP)]} { return $::env(TEMP) }
        if {[info exists ::env(TMP)]} { return $::env(TMP) }
        return "/tmp"
    }
}
```

> **注意**：OrCAD Capture 的 TCL 解释器可能不包含 json 包。需要实现简易 JSON 序列化/反序列化函数（TCL dict ↔ JSON string）。

#### 1.2 `Cadence/capture/capture_bom.tcl`（BOM 功能模块）

使用 Dbo Database API 遍历设计，收集元器件属性：
```tcl
proc ::BoomSkill::getBomData {params} {
    set lSession $::DboSession_s_pDboSession
    DboSession -this $lSession
    set lStatus [DboState]

    # Get active design
    set lDesign [getActiveDesign $lSession $lStatus]

    # Iterate all schematics -> pages -> part instances
    # Collect: Reference, Value, PCB Footprint, custom properties
    # Return as dict list
}

proc ::BoomSkill::exportBom {params} {
    set bomData [getBomData $params]
    set outputPath [dict get $params outputPath]
    set format [dict getdef $params format "csv"]
    # Write CSV/Excel output
}
```

#### 1.3 `Cadence/capture/capture_properties.tcl`（属性修改模块）

```tcl
proc ::BoomSkill::batchSetProperties {params} {
    # params: {parts: [{refdes: "U1", properties: {Value: "100nF", ...}}, ...]}
    # Use DboPlacedInst SetEffectivePropStringValue
}

proc ::BoomSkill::getPartProperties {params} {
    # params: {refdes: "U1"} or {all: true}
    # Return all properties for specified parts
}
```

#### 1.4 `Cadence/capture/capture_drc.tcl`（DRC 模块）

```tcl
proc ::BoomSkill::runDrc {params} {
    # Trigger DRC via User Action commands
    # Or implement custom checks using Dbo API
    # Return: {violations: [{type: "...", message: "...", location: "..."}, ...]}
}
```

#### 1.5 `Cadence/capture/capture_library.tcl`（库管理模块）

```tcl
proc ::BoomSkill::getLibParts {params} {
    # Open .olb file, iterate DboLib -> DboCell -> DboSymbol
    # Return part list with metadata
}

proc ::BoomSkill::exportSymbols {params} {
    # Export selected symbols from library
}

proc ::BoomSkill::getLibraryInfo {params} {
    # Return library metadata: path, part count, etc.
}
```

#### 1.6 `Cadence/capture/capture_json.tcl`（JSON 工具函数）

OrCAD Capture 的 TCL 可能没有 json 包，需要自行实现：
```tcl
proc ::BoomSkill::parseJson {str} { ... }
proc ::BoomSkill::toJson {dict_or_list} { ... }
proc ::BoomSkill::jsonEscape {str} { ... }
```

---

## 阶段二：Electron Main Process — Capture IPC 层

### 修改文件：`Frontend/electron/main.cjs`

#### 2.1 新增 Capture Bridge 连接管理

```javascript
// --- Capture Bridge Constants ---
const CAPTURE_BRIDGE_PORT_DEFAULT = 12346;
const CAPTURE_BRIDGE_DIR = "boomskill_capture_bridge";

function getCaptureBridgeDir() {
  return path.join(os.tmpdir(), CAPTURE_BRIDGE_DIR);
}

function getCaptureBridgeReadyPath() {
  return path.join(getCaptureBridgeDir(), "bridge.ready");
}

function getCaptureBridgeTcpPort() {
  const readyPath = getCaptureBridgeReadyPath();
  if (!isExistingFile(readyPath)) return null;
  try {
    const text = String(fs.readFileSync(readyPath, "utf8") || "").trim();
    const match = text.match(/^ready\s+tcp\s+(\d+)$/i);
    return match ? parseInt(match[1], 10) : null;
  } catch { return null; }
}

function isCaptureBridgeReady() {
  return getCaptureBridgeTcpPort() !== null;
}

async function runViaCaptureBridge(commandObj, { timeoutMs = 45000 } = {}) {
  const tcpPort = getCaptureBridgeTcpPort();
  if (!tcpPort) {
    throw appError("CAPTURE_BRIDGE_OFFLINE", "OrCAD Capture bridge is offline.",
      "Please load capture_bridge.tcl in OrCAD Capture Command Window.");
  }

  const requestId = `${Date.now()}-${Math.random().toString(16).slice(2, 10)}`;
  sendLog(`[capture-bridge] Sending request: ${requestId}`);

  return new Promise((resolve, reject) => {
    const client = net.connect(tcpPort, '127.0.0.1');
    let responseBuffer = '';
    let timer = null;

    const cleanup = () => {
      if (timer) { clearTimeout(timer); timer = null; }
      client.destroy();
    };

    timer = setTimeout(() => {
      cleanup();
      reject(appError("CAPTURE_BRIDGE_TIMEOUT", "Capture bridge request timed out.",
        `Request ${requestId} did not complete within ${timeoutMs}ms`));
    }, timeoutMs);

    client.on('connect', () => {
      const request = JSON.stringify({
        id: requestId,
        command: commandObj.command,
        params: commandObj.params || {}
      }) + '\n';
      client.write(request);
    });

    client.on('data', (chunk) => {
      responseBuffer += chunk.toString();
      const newlineIndex = responseBuffer.indexOf('\n');
      if (newlineIndex !== -1) {
        const line = responseBuffer.slice(0, newlineIndex);
        responseBuffer = responseBuffer.slice(newlineIndex + 1);
        try {
          const response = JSON.parse(line);
          if (response.error) {
            cleanup();
            reject(appError(response.error, "Capture bridge error", response.message || "Unknown error"));
            return;
          }
          if (response.id === requestId) {
            cleanup();
            sendLog(`[capture-bridge] Request done: ${requestId}`);
            resolve({ ok: true, via: "capture-bridge", ...response });
          }
        } catch (error) {
          cleanup();
          reject(appError("CAPTURE_BRIDGE_PARSE_ERROR", "Failed to parse Capture bridge response.", error.message));
        }
      }
    });

    client.on('error', (error) => {
      cleanup();
      reject(appError("CAPTURE_BRIDGE_CONNECTION_ERROR", "Failed to connect to Capture bridge.", error.message));
    });

    client.on('end', () => {
      if (timer) {
        cleanup();
        reject(appError("CAPTURE_BRIDGE_DISCONNECTED", "Capture bridge disconnected unexpectedly.",
          `Request ${requestId} was not completed`));
      }
    });
  });
}
```

#### 2.2 新增 IPC Handlers

```javascript
// --- Capture Bridge Status ---
ipcMain.handle("capture:bridge-status",
  invokeResult(async () => {
    const port = getCaptureBridgeTcpPort();
    const captureRunning = await isCaptureProcessRunning();
    return {
      bridgeReady: port !== null,
      captureRunning,
      mode: port ? "tcp" : "unknown"
    };
  }, "CAPTURE_BRIDGE_STATUS_FAILED")
);

// --- BOM Tool ---
ipcMain.handle("capture:get-bom-data",
  invokeResult(async (_event, payload = {}) => {
    return runViaCaptureBridge({ command: "getBomData", params: payload });
  }, "CAPTURE_BOM_FAILED")
);

ipcMain.handle("capture:export-bom",
  invokeResult(async (_event, payload = {}) => {
    const outputDir = String(payload.outputDir || "").trim();
    if (!outputDir || !isExistingDirectory(outputDir)) {
      throw appError("INVALID_OUTPUT_DIR", "Output directory does not exist.");
    }
    return runViaCaptureBridge({
      command: "exportBom",
      params: { ...payload, outputDir }
    }, { timeoutMs: 120000 });
  }, "CAPTURE_EXPORT_BOM_FAILED")
);

// --- Properties Tool ---
ipcMain.handle("capture:get-part-properties",
  invokeResult(async (_event, payload = {}) => {
    return runViaCaptureBridge({ command: "getPartProperties", params: payload });
  }, "CAPTURE_GET_PROPERTIES_FAILED")
);

ipcMain.handle("capture:batch-set-properties",
  invokeResult(async (_event, payload = {}) => {
    const parts = payload.parts;
    if (!Array.isArray(parts) || !parts.length) {
      throw appError("EMPTY_PARTS", "No parts specified for property update.");
    }
    return runViaCaptureBridge({
      command: "batchSetProperties",
      params: payload
    }, { timeoutMs: 120000 });
  }, "CAPTURE_SET_PROPERTIES_FAILED")
);

// --- DRC Tool ---
ipcMain.handle("capture:run-drc",
  invokeResult(async (_event, payload = {}) => {
    return runViaCaptureBridge({
      command: "runDrc",
      params: payload
    }, { timeoutMs: 180000 });
  }, "CAPTURE_DRC_FAILED")
);

// --- Library Tool ---
ipcMain.handle("capture:get-lib-parts",
  invokeResult(async (_event, payload = {}) => {
    const libPath = String(payload.libPath || "").trim();
    if (!libPath) {
      throw appError("EMPTY_LIB_PATH", "Library path is empty.");
    }
    return runViaCaptureBridge({ command: "getLibParts", params: payload });
  }, "CAPTURE_GET_LIB_PARTS_FAILED")
);

ipcMain.handle("capture:export-symbols",
  invokeResult(async (_event, payload = {}) => {
    return runViaCaptureBridge({
      command: "exportSymbols",
      params: payload
    }, { timeoutMs: 120000 });
  }, "CAPTURE_EXPORT_SYMBOLS_FAILED")
);

ipcMain.handle("capture:get-library-info",
  invokeResult(async (_event, payload = {}) => {
    return runViaCaptureBridge({ command: "getLibraryInfo", params: payload });
  }, "CAPTURE_GET_LIBRARY_INFO_FAILED")
);
```

#### 2.3 Capture 进程检测

```javascript
let captureProcessStateCache = {
  imageName: "",
  value: false,
  expiresAt: 0
};

async function isCaptureProcessRunning(settings = readSettings()) {
  const exePath = String(settings.captureExe || "").trim();
  const imageName = path.basename(exePath || "capture.exe").trim().toLowerCase();
  if (!imageName) return false;

  const now = Date.now();
  if (captureProcessStateCache.imageName === imageName && captureProcessStateCache.expiresAt > now) {
    return captureProcessStateCache.value;
  }

  try {
    const result = await queryProcessListByImageName(imageName);
    if (!result.ok) {
      captureProcessStateCache = { imageName, value: false, expiresAt: Date.now() + ALLEGRO_PROCESS_CACHE_TTL_MS };
      return false;
    }
    const rows = String(result.stdout || "").split(/\r?\n/).map(l => l.trim().toLowerCase()).filter(Boolean);
    const isRunning = rows.some(line => line.startsWith(`"${imageName}"`));
    captureProcessStateCache = { imageName, value: isRunning, expiresAt: Date.now() + ALLEGRO_PROCESS_CACHE_TTL_MS };
    return isRunning;
  } catch {
    captureProcessStateCache = { imageName, value: false, expiresAt: Date.now() + ALLEGRO_PROCESS_CACHE_TTL_MS };
    return false;
  }
}
```

#### 2.4 Settings 扩展

```javascript
function defaultSettings() {
  return {
    allegroExe: "",
    captureExe: ""  // NEW
  };
}

function normalizeSettings(input) {
  return {
    ...defaultSettings(),
    allegroExe: String(input && input.allegroExe ? input.allegroExe : "").trim(),
    captureExe: String(input && input.captureExe ? input.captureExe : "").trim()
  };
}
```

#### 2.5 Capture 自动检测

```javascript
async function discoverCaptureExecutables({ preferredPath = "", timeoutMs = 9000 } = {}) {
  // Similar to discoverAllegroExecutables() but:
  // - Look for capture.exe (not allegro.exe)
  // - Search tools/capture/ subdirectory instead of tools/bin/
  // - Same registry search logic (Cadence keys)
  // - Same common path scanning (C:\Cadence\SPB_xx.x\...)
}
```

---

## 阶段三：Preload 层扩展

### 修改文件：`Frontend/electron/preload.cjs`

在 `contextBridge.exposeInMainWorld("boomskillApi", { ... })` 中新增：

```javascript
// Capture Bridge
getCaptureBridgeStatus: () => invokeChecked("capture:bridge-status"),
autoDetectCapture: (payload) => invokeChecked("settings:auto-detect-capture", payload || {}),

// BOM
getCaptureBomData: (payload) => invokeChecked("capture:get-bom-data", payload || {}),
exportCaptureBom: (payload) => invokeChecked("capture:export-bom", payload),

// Properties
getCapturePartProperties: (payload) => invokeChecked("capture:get-part-properties", payload || {}),
captureBatchSetProperties: (payload) => invokeChecked("capture:batch-set-properties", payload),

// DRC
runCaptureDrc: (payload) => invokeChecked("capture:run-drc", payload || {}),

// Library
getCaptureLibParts: (payload) => invokeChecked("capture:get-lib-parts", payload),
exportCaptureSymbols: (payload) => invokeChecked("capture:export-symbols", payload),
getCaptureLibraryInfo: (payload) => invokeChecked("capture:get-library-info", payload || {}),
```

---

## 阶段四：前端 TypeScript 类型 + API 绑定

### 4.1 修改 `Frontend/src/features/boomskill/types.ts`

新增类型定义：

```typescript
// --- Capture Bridge ---
export interface CaptureBridgeStatus {
  bridgeReady?: boolean;
  captureRunning?: boolean;
  mode?: string;
}

// --- BOM ---
export interface BomItem {
  refdes: string;
  value: string;
  footprint: string;
  partName: string;
  quantity: number;
  schematicPage: string;
  properties: Record<string, string>;
}

export interface BomExportPayload {
  outputDir: string;
  format: "csv" | "xlsx" | "tsv";
  groupBy?: "value" | "partName" | "footprint";
  includeProperties?: string[];
}

export interface BomDataResult {
  items: BomItem[];
  designName: string;
  totalParts: number;
}

// --- Properties ---
export interface PartPropertyUpdate {
  refdes: string;
  properties: Record<string, string>;
}

export interface BatchSetPropertiesPayload {
  parts: PartPropertyUpdate[];
}

export interface PartPropertiesResult {
  parts: Array<{
    refdes: string;
    partName: string;
    properties: Record<string, string>;
  }>;
}

// --- DRC ---
export interface DrcViolation {
  type: string;
  severity: "error" | "warning" | "info";
  message: string;
  location: string;
  refdes?: string;
}

export interface DrcPayload {
  checks?: string[];  // Specific checks to run, empty = all
}

export interface DrcResult {
  passed: boolean;
  violations: DrcViolation[];
  summary: {
    errors: number;
    warnings: number;
    infos: number;
  };
}

// --- Library ---
export interface LibPartInfo {
  name: string;
  partCount: number;
  description?: string;
  pinCount?: number;
}

export interface LibraryInfo {
  path: string;
  name: string;
  parts: LibPartInfo[];
  totalParts: number;
}

export interface ExportCaptureSymbolsPayload {
  libPath: string;
  symbols: string[];
  outputDir: string;
}

// --- Settings (扩展 AppFormState) ---
export interface AppFormState {
  allegroExe: string;
  captureExe: string;  // NEW
}
```

### 4.2 修改 `Frontend/src/features/boomskill/api/boomskill-api.ts`

在 `BoomskillApi` interface 中新增：

```typescript
// Capture Bridge
getCaptureBridgeStatus: () => Promise<CaptureBridgeStatus>;
autoDetectCapture: (value: { preferredPath?: string; timeoutMs?: number }) => Promise<AutoDetectAllegroResult>;

// BOM
getCaptureBomData: (value?: Record<string, unknown>) => Promise<BomDataResult>;
exportCaptureBom: (value: BomExportPayload) => Promise<BridgeCommandResult>;

// Properties
getCapturePartProperties: (value?: { refdes?: string }) => Promise<PartPropertiesResult>;
captureBatchSetProperties: (value: BatchSetPropertiesPayload) => Promise<BridgeCommandResult>;

// DRC
runCaptureDrc: (value?: DrcPayload) => Promise<DrcResult>;

// Library
getCaptureLibParts: (value: { libPath: string }) => Promise<LibraryInfo>;
exportCaptureSymbols: (value: ExportCaptureSymbolsPayload) => Promise<BridgeCommandResult>;
getCaptureLibraryInfo: (value?: Record<string, unknown>) => Promise<LibraryInfo>;
```

对应 `boomskillApi` 对象中新增 `bindApiMethod` 绑定。

### 4.3 修改 `Frontend/src/features/boomskill/constants.ts`

新增工具注册 + 新增 tag `"schematic"`：

```typescript
// types.ts 中 SkillToolTag 新增:
export type SkillToolTag = "import" | "graphics" | "automation" | "management" | "utility" | "schematic";

// constants.ts SKILL_TOOL_ITEMS 中追加：
{
  id: "capture-bom",
  title: "BOM Export",
  description: "Export Bill of Materials from OrCAD Capture.",
  tags: ["schematic", "import"]
},
{
  id: "capture-properties",
  title: "Batch Properties",
  description: "Batch modify component properties in OrCAD Capture.",
  tags: ["schematic", "management"]
},
{
  id: "capture-drc",
  title: "Schematic DRC",
  description: "Run Design Rule Check on OrCAD Capture schematics.",
  tags: ["schematic", "automation"]
},
{
  id: "capture-library",
  title: "Library Manager",
  description: "Manage OrCAD Capture component libraries (.olb).",
  tags: ["schematic", "management"]
}

// HOME_TOOL_FILTER_ITEMS 中追加：
{
  id: "schematic",
  label: "Schematic",
  icon: FileText  // from lucide-react
}
```

---

## 阶段五：前端 4 个工具页面

### 5.1 `Frontend/src/features/boomskill/views/capture-bom-view.tsx`

**功能**：
- "Load BOM Data" 按钮从 Capture 读取当前设计的所有元器件
- 表格展示：RefDes | Value | Footprint | Part Name | Page
- 搜索/筛选功能
- 分组方式选择（按 Value / Part Name / Footprint）
- "Export" 按钮 → 选择输出目录 → 选择格式（CSV/TSV）→ 导出

**Props 模式**：同现有工具，接收 `busy`, `captureBridgeAvailable`, `pickDirectory`, 以及对应 action handlers。

### 5.2 `Frontend/src/features/boomskill/views/capture-properties-view.tsx`

**功能**：
- "Load Parts" 按钮读取所有元器件及其属性
- 表格展示所有部件，可编辑属性单元格
- 批量操作：选择多个元器件 → 设置公共属性值
- "Apply Changes" 按钮将修改写回 Capture
- 显示修改前/后对比

**UI 结构**：
- 左侧：部件列表（带搜索和多选）
- 右侧：属性编辑面板
- 底部：操作按钮

### 5.3 `Frontend/src/features/boomskill/views/capture-drc-view.tsx`

**功能**：
- 显示可选的 DRC 检查项（checkbox）
- "Run DRC" 按钮
- 结果以表格/列表展示违规项
- 按严重程度分组/排序（Error > Warning > Info）
- 显示统计摘要

### 5.4 `Frontend/src/features/boomskill/views/capture-library-view.tsx`

**功能**：
- "Browse .olb" 按钮选择库文件路径
- 展示库中所有 Part/Symbol 列表
- 搜索/筛选
- 多选 + "Export Selected" 导出到指定目录
- 显示库元数据（名称、部件数量等）

---

## 阶段六：App 层接线

### 6.1 修改 `Frontend/src/App.tsx`

- 新增 `captureBridgeStatus` state
- 新增 Capture bridge 定时刷新
- 新增 4 个 action handlers：`runCaptureBom`, `runCaptureProperties`, `runCaptureDrc`, `runCaptureLibrary`
- `AppFormState` 新增 `captureExe`
- Settings 相关函数（load/save）适配新字段
- 将新 handlers 传递给 `AppContent`

### 6.2 修改 `Frontend/src/features/boomskill/views/app-content.tsx`

- import 4 个新 view
- `AppContentProps` 新增对应 props
- `renderToolBody()` 中新增 4 个 `if (selectedToolId === "capture-xxx")` 分支

### 6.3 修改 Settings View

- 新增 "OrCAD Capture Executable" 输入框 + Browse + Auto-detect
- 显示 Capture Bridge 状态
- Capture 相关诊断检查

---

## 阶段七：AppFooter 状态显示

修改 `AppFooter` 显示 Capture bridge 状态（与 Allegro bridge 并列）。

---

## 文件修改清单

### 新建文件（10 个）
| 文件 | 用途 |
|------|------|
| `Cadence/capture/capture_bridge.tcl` | TCL Bridge 核心 + socket server |
| `Cadence/capture/capture_json.tcl` | JSON 序列化/反序列化 |
| `Cadence/capture/capture_bom.tcl` | BOM 功能 TCL 实现 |
| `Cadence/capture/capture_properties.tcl` | 属性修改 TCL 实现 |
| `Cadence/capture/capture_drc.tcl` | DRC 检查 TCL 实现 |
| `Cadence/capture/capture_library.tcl` | 库管理 TCL 实现 |
| `Frontend/src/features/boomskill/views/capture-bom-view.tsx` | BOM 工具 UI |
| `Frontend/src/features/boomskill/views/capture-properties-view.tsx` | 属性修改 UI |
| `Frontend/src/features/boomskill/views/capture-drc-view.tsx` | DRC 工具 UI |
| `Frontend/src/features/boomskill/views/capture-library-view.tsx` | 库管理 UI |

### 修改文件（7 个）
| 文件 | 修改内容 |
|------|---------|
| `Frontend/electron/main.cjs` | 新增 Capture bridge 连接管理 + 8 个 IPC handlers + Capture 检测 + Settings 扩展 |
| `Frontend/electron/preload.cjs` | 新增 10 个 Capture API 方法暴露 |
| `Frontend/src/features/boomskill/types.ts` | 新增 Capture 相关类型 ~60 行 + AppFormState 扩展 |
| `Frontend/src/features/boomskill/api/boomskill-api.ts` | BoomskillApi 接口 + 绑定新增 ~30 行 |
| `Frontend/src/features/boomskill/constants.ts` | 新增 4 个工具项 + "Schematic" filter |
| `Frontend/src/features/boomskill/views/app-content.tsx` | 新增 4 个工具路由 |
| `Frontend/src/App.tsx` | 新增 Capture state/actions + Settings 适配 |

---

## 建议开发顺序

1. **Phase 1**：`capture_bridge.tcl` + `capture_json.tcl` — 先通 ping/pong 验证 TCP 通信
2. **Phase 2**：`main.cjs` Capture bridge 管理 + `preload.cjs` + Settings 扩展
3. **Phase 3**：`types.ts` + `boomskill-api.ts` + `constants.ts` 类型/注册
4. **Phase 4**：按工具逐个实现（每个工具 = TCL 模块 + IPC handler + View）：
   - 4a: BOM Export（最直观，适合验证整个链路）
   - 4b: Batch Properties
   - 4c: Schematic DRC
   - 4d: Library Manager
5. **Phase 5**：Settings 页面、App 接线、Footer 状态

---

## 验证方法

1. **TCL Bridge 测试**：在 OrCAD Capture Command Window 中 `source capture_bridge.tcl`，用 `telnet localhost 12346` 发送 `{"id":"1","command":"ping","params":{}}` 验证响应
2. **Electron 端对端测试**：启动 dev 模式，在 Settings 页配置 Capture 路径，检查 Bridge Status 显示 online
3. **工具测试**：打开一个有原理图的 .opj，逐个测试 BOM 读取、属性修改、DRC、库管理
4. **边界测试**：Capture 未启动时操作应显示友好错误提示

---

## 注意事项

- OrCAD Capture TCL 解释器版本较老（约 8.4），不支持 `lmap`、`dict map` 等新语法，需用 `foreach` 替代
- `DboTclHelper_sMakeCString` / `DboTclHelper_sGetConstCharPtr` 是所有 Dbo API 的必要转换函数
- TCL socket server 在 Capture 的 event loop 中运行，不会阻塞 UI，但每次只能处理一个请求（串行）
- 所有文件路径在 TCL 中使用正斜杠 `/`，与 Allegro SKILL 保持一致
- Capture TCL 脚本放在 `Cadence/capture/` 子目录，与 Allegro SKILL 代码分离

---

## OrCAD Capture TCL API 参考

### 关键 Dbo 类层次
```
DboSession (单例入口)
  ├── DboDesign (.dsn)
  │     └── DboSchematic
  │           └── DboPage
  │                 ├── DboPlacedInst (元器件实例)
  │                 │     └── DboPortInst (引脚)
  │                 ├── DboWire (连线)
  │                 ├── DboNet (网络)
  │                 └── DboAlias (别名)
  └── DboLib (.olb)
        ├── DboCell
        ├── DboSymbol
        └── DboPackage
```

### 常用 TCL 命令模式
```tcl
# 获取 Session
set lSession $::DboSession_s_pDboSession
DboSession -this $lSession

# 字符串转换（所有 Dbo API 必须）
set lCString [DboTclHelper_sMakeCString "some text"]
set tclStr [DboTclHelper_sGetConstCharPtr $lCString]

# 获取设计
set lStatus [DboState]
set lDesignPath [DboTclHelper_sMakeCString "D:/project/design.dsn"]
set lDesign [$lSession GetDesignAndSchematics $lDesignPath $lStatus]

# 遍历元器件
set lPagesIter [$lSchematic NewPagesIter $lStatus]
set lPage [$lPagesIter NextPage $lStatus]
# ... iterate ...
delete_DboSchematicPagesIter $lPagesIter

# 读取属性
set lPropName [DboTclHelper_sMakeCString "Reference"]
set lPropValue [DboTclHelper_sMakeCString ""]
$lPlaceInst GetEffectivePropStringValue $lPropName $lPropValue
set refdes [DboTclHelper_sGetConstCharPtr $lPropValue]

# 设置属性
set lNewValue [DboTclHelper_sMakeCString "100nF"]
$lPlaceInst SetEffectivePropStringValue $lPropName $lNewValue
```

### 关键参考文档
- `$CDS_ROOT/tools/capture/tclscripts/OrCAD_Capture_TclTk_Extensions.pdf` — 官方 TCL API 手册
- `$CDS_ROOT/tools/capture/tclscripts/capAutoLoad/` — 自动加载脚本目录
- `$CDS_ROOT/tools/capture/tclscripts/capinit.tcl` — 启动脚本
- `$CDS_ROOT/tools/capture/tclscripts/capDRC/` — 自定义 DRC 脚本
