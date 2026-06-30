/**
 * bridge-allegro.cjs — Allegro 桥接逻辑
 *
 * 提供 Allegro bridge 的 probe、run、SKILL 执行等功能。
 * 依赖 bridge-comm.cjs 进行底层 TCP 通信。
 */

const fs = require("fs");
const path = require("path");
const { toFiniteNumber, appError } = require("./utils.cjs");
const {
  BRIDGE_PROBE_TIMEOUT_MS,
  createBridgeRequestId,
  extractBridgeSignature,
  sendJsonLineRequest,
  isBridgeProbeOfflineCode,
  getBridgeProbeErrorDetail
} = require("./bridge-comm.cjs");

const ALLEGRO_BRIDGE_SIGNATURE = "boomflow-allegro-bridge";

// 由 init() 注入的外部依赖
let _sendLog = () => {};
let _getBridgeTcpPort = () => 8331;
let _getBoomFlowMainPath = () => "";
let _getBridgeDir = () => "";
let _ensureBridgeDir = () => {};
let _readSettings = () => ({ allegroExe: "", captureExe: "" });
let _isAllegroProcessRunning = async () => false;
let _isExistingFile = () => false;

/**
 * 注入外部依赖。必须在使用其他函数前调用。
 */
function init(deps) {
  if (deps.sendLog) _sendLog = deps.sendLog;
  if (deps.getBridgeTcpPort) _getBridgeTcpPort = deps.getBridgeTcpPort;
  if (deps.getBoomFlowMainPath) _getBoomFlowMainPath = deps.getBoomFlowMainPath;
  if (deps.getBridgeDir) _getBridgeDir = deps.getBridgeDir;
  if (deps.ensureBridgeDir) _ensureBridgeDir = deps.ensureBridgeDir;
  if (deps.readSettings) _readSettings = deps.readSettings;
  if (deps.isAllegroProcessRunning) _isAllegroProcessRunning = deps.isAllegroProcessRunning;
  if (deps.isExistingFile) _isExistingFile = deps.isExistingFile;
}

// ── SKILL 数据格式转换 ──

function toSkillPath(inputPath) {
  return inputPath.replace(/\\/g, "/");
}

function toSkillLiteral(value) {
  const normalized = String(value ?? "")
    .replace(/\r?\n/g, " ")
    .replace(/"/g, '\\"');
  return `"${normalized}"`;
}

function toSkillPathLiteral(inputPath) {
  return toSkillLiteral(toSkillPath(inputPath));
}

function toSkillValueLiteral(value) {
  if (value === null || value === undefined) {
    return "nil";
  }
  if (typeof value === "boolean") {
    return value ? "t" : "nil";
  }
  if (typeof value === "number") {
    return Number.isFinite(value) ? String(value) : "nil";
  }
  if (typeof value === "string") {
    return toSkillLiteral(value);
  }
  if (Array.isArray(value)) {
    if (value.length === 0) {
      return "nil";
    }
    const items = value.map(toSkillValueLiteral);
    return `list(${items.join(" ")})`;
  }
  if (typeof value === "object") {
    const entries = Object.entries(value)
      .filter(([, v]) => v !== undefined)
      .map(([k, v]) => `?${k} ${toSkillValueLiteral(v)}`);
    if (!entries.length) {
      return "nil";
    }
    return entries.join(" ");
  }
  return toSkillLiteral(String(value));
}

function buildSkillCallExpression(funcName, params = []) {
  const normalized = String(funcName || "").trim();
  if (!normalized || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(normalized)) {
    return "";
  }
  if (!Array.isArray(params) || params.length === 0) {
    return `${normalized}()`;
  }
  const args = params.map(toSkillValueLiteral);
  return `${normalized}(${args.join(" ")})`;
}

function buildToolLoadExpression(loadPath) {
  return `boomflow_load_skill_file(${loadPath})`;
}

function normalizeKeyword(value) {
  return String(value || "")
    .trim()
    .replace(/[^A-Za-z0-9_\-]/g, "");
}

function isSkillNilLike(value) {
  if (value === null || value === undefined) {
    return true;
  }
  const text = String(value).trim().toLowerCase();
  return text === "" || text === "nil" || text === "unbound" || text === '""';
}

function normalizeSkillResultText(raw) {
  let text = String(raw ?? "").trim();
  if (/^".*"$/.test(text)) {
    text = text.slice(1, -1);
  }
  text = text.replace(/\\\\/g, "\\").replace(/\\"/g, '"');
  return text.trim();
}

function normalizeSkillResultPath(raw) {
  const text = normalizeSkillResultText(raw);
  if (!text) {
    return "";
  }
  const normalized = text.replace(/\//g, "\\");
  try {
    return path.normalize(normalized);
  } catch {
    return normalized;
  }
}

// ── Probe ──

async function probeAllegroBridge() {
  const port = _getBridgeTcpPort();
  const requestId = createBridgeRequestId();
  try {
    const response = await sendJsonLineRequest(
      port,
      { id: requestId, command: "ping", timeout: BRIDGE_PROBE_TIMEOUT_MS },
      {
        timeoutMs: BRIDGE_PROBE_TIMEOUT_MS,
        timeoutCode: "ALLEGRO_BRIDGE_PROBE_TIMEOUT",
        timeoutMessage: "Allegro bridge probe timed out.",
        connectionCode: "ALLEGRO_BRIDGE_PROBE_CONNECTION_ERROR",
        connectionMessage: "Failed to connect to Allegro bridge port.",
        parseCode: "ALLEGRO_BRIDGE_PROBE_PARSE_ERROR",
        parseMessage: "Failed to parse Allegro bridge probe response.",
        disconnectedCode: "ALLEGRO_BRIDGE_PROBE_DISCONNECTED",
        disconnectedMessage: "Allegro bridge probe disconnected unexpectedly."
      }
    );

    if (!response || response.id !== requestId) {
      return {
        ready: false,
        reason: "unexpected",
        mode: "unknown",
        detail: `127.0.0.1:${port} responded with unexpected probe id.`
      };
    }
    if (response.error) {
      return {
        ready: false,
        reason: "unexpected",
        mode: "unknown",
        detail: String(response.message || response.error || "Unknown Allegro bridge probe error.")
      };
    }

    const signature = extractBridgeSignature(response.result);
    if (signature !== ALLEGRO_BRIDGE_SIGNATURE) {
      return {
        ready: false,
        reason: "unexpected",
        mode: "unknown",
        detail: `127.0.0.1:${port} is reachable but not BoomFlow Allegro bridge (signature=${signature || "empty"}).`
      };
    }

    return { ready: true, reason: "ok", mode: "tcp", detail: "" };
  } catch (error) {
    const code = String(error && error.code ? error.code : "");
    return {
      ready: false,
      reason: isBridgeProbeOfflineCode(code) ? "offline" : "unexpected",
      mode: "unknown",
      detail: getBridgeProbeErrorDetail(error, `127.0.0.1:${port}`)
    };
  }
}

// ── Session State ──

async function getAllegroSessionState(settings, bridgeProbe = null) {
  settings = settings || _readSettings();
  const probe = bridgeProbe && typeof bridgeProbe === "object"
    ? bridgeProbe
    : await probeAllegroBridge();
  if (probe.ready) {
    return {
      allegroRunning: true,
      bridgeReady: true,
      detectedBy: "bridge"
    };
  }
  return {
    allegroRunning: await _isAllegroProcessRunning(settings),
    bridgeReady: false,
    detectedBy: "tasklist"
  };
}

async function getBridgeStatus(settings) {
  settings = settings || _readSettings();
  const bridgeProbe = await probeAllegroBridge();
  const sessionState = await getAllegroSessionState(settings, bridgeProbe);
  return {
    bridgeReady: Boolean(bridgeProbe.ready),
    allegroRunning: Boolean(sessionState.allegroRunning),
    mode: bridgeProbe.ready ? "tcp" : "unknown"
  };
}

// ── Bridge Execution ──

async function runViaBridge(commandExpr, { timeoutMs = 45000 } = {}) {
  const tcpPort = _getBridgeTcpPort();
  const bridgeProbe = await probeAllegroBridge();
  if (!bridgeProbe.ready) {
    if (bridgeProbe.reason === "unexpected") {
      throw appError(
        "BRIDGE_PORT_CONFLICT",
        "Allegro bridge port is occupied by another service.",
        bridgeProbe.detail || `Expected BoomFlow Allegro bridge on 127.0.0.1:${tcpPort}.`
      );
    }
    throw appError(
      "BRIDGE_OFFLINE",
      "BoomFlow TCP bridge is offline.",
      `Ensure BoomFlow is loaded in the open Allegro session (127.0.0.1:${tcpPort}).`
    );
  }

  const requestId = createBridgeRequestId();
  _sendLog(`[tcp-bridge] Sending request: ${requestId}`);
  const response = await sendJsonLineRequest(
    tcpPort,
    {
      id: requestId,
      command: commandExpr,
      timeout: timeoutMs
    },
    {
      timeoutMs,
      timeoutCode: "BRIDGE_TIMEOUT",
      timeoutMessage: "TCP bridge request timed out.",
      connectionCode: "BRIDGE_CONNECTION_ERROR",
      connectionMessage: "Failed to connect to TCP bridge.",
      parseCode: "BRIDGE_PARSE_ERROR",
      parseMessage: "Failed to parse TCP bridge response.",
      disconnectedCode: "BRIDGE_DISCONNECTED",
      disconnectedMessage: "TCP bridge disconnected unexpectedly."
    }
  );

  if (!response || response.id !== requestId) {
    throw appError(
      "BRIDGE_PROTOCOL_MISMATCH",
      "Unexpected TCP bridge response id.",
      `Expected ${requestId}, got ${String(response && response.id ? response.id : "(empty)")}`
    );
  }
  if (response.error) {
    throw appError(
      response.error,
      "TCP bridge error",
      response.message || "Unknown error"
    );
  }

  const status = response.status || "OK";
  if (!status || status.toUpperCase() === "OK" || status.toUpperCase().startsWith("OK:")) {
    _sendLog(`[tcp-bridge] Request done: ${requestId} (${status})`);
    return { ok: true, via: "tcp-bridge", status, result: response.result };
  }

  throw appError(
    "BRIDGE_EXEC_FAILED",
    "Execution in Allegro session failed.",
    status
  );
}

// ── SKILL Execution Helpers ──

function normalizeExecutionMode(value) {
  const normalized = String(value || "bridge").trim().toLowerCase();
  if (normalized === "bridge" || normalized === "auto") {
    return "bridge";
  }
  if (normalized === "spawn") {
    return "spawn";
  }
  return "bridge";
}

function createInlineSkillFile(scriptText) {
  _ensureBridgeDir();
  const tempDir = fs.mkdtempSync(path.join(_getBridgeDir(), "inline-skill-"));
  const filePath = path.join(tempDir, "inline.il");
  const normalizedScript = String(scriptText || "").replace(/\r\n/g, "\n");
  fs.writeFileSync(filePath, `${normalizedScript}\n`, "utf8");
  return {
    filePath,
    cleanup: () => {
      try {
        fs.rmSync(tempDir, { recursive: true, force: true });
      } catch (error) {
        _sendLog(`[warn] inline script cleanup failed: ${error.message}`);
      }
    }
  };
}

function toBridgeExpressionFromCommand(command) {
  const raw = String(command || "").trim();
  if (!raw) {
    return "";
  }
  const withoutPrefix = raw.replace(/^skill\s+/i, "").trim();
  if (!withoutPrefix || /[\r\n]/.test(withoutPrefix)) {
    return "";
  }
  if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(withoutPrefix)) {
    return `${withoutPrefix}()`;
  }
  if (/^\(.*\)$/.test(withoutPrefix)) {
    return withoutPrefix;
  }
  if (/^[A-Za-z_][A-Za-z0-9_]*\s*\(.*\)$/.test(withoutPrefix)) {
    return withoutPrefix;
  }
  if (/^(load|evalstring)\s*\(.*\)$/i.test(withoutPrefix)) {
    return withoutPrefix;
  }
  return "";
}

// ── Main SKILL Execution Orchestrator ──

async function executeSkillRequest(payload = {}) {
  const settings = _readSettings();
  const executionMode = normalizeExecutionMode(payload.executionMode);
  const target = String(payload.target || "command").trim().toLowerCase();
  const shouldLoadMain = Boolean(payload.loadMain);
  const toolFile = String(payload.toolFile || "").trim();
  const shouldReloadToolFile =
    Boolean(payload.reloadToolFile) || toolFile === "auto_via" || toolFile === "silk";
  const timeoutMs = Math.max(
    1000,
    toFiniteNumber(
      payload.timeoutMs !== undefined ? payload.timeoutMs : payload.bridgeTimeoutMs,
      45000
    )
  );
  const ilPath = toSkillPath(_getBoomFlowMainPath());
  const toolFilePath = toolFile
    ? toSkillPath(path.join(path.dirname(_getBoomFlowMainPath()), "tools", `${toolFile}.il`))
    : "";

  let cleanupInlineScript = null;
  let bridgeExpr = "";
  let loadGuardFunction = "boomflow_bridge_init";

  try {
    if (executionMode === "spawn") {
      throw appError(
        "SPAWN_DISABLED",
        "Launching a new Allegro process from BoomFlow is disabled.",
        "Please open Allegro manually and load Cadence/allegro/boomflow_bridge.il in that session."
      );
    }

    if (target === "command") {
      const command = String(payload.command || "").trim();
      const normalizedCommand = command.replace(/^skill\s+/i, "").trim();
      const params = Array.isArray(payload.params) ? payload.params : [];
      if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(normalizedCommand)) {
        loadGuardFunction = normalizedCommand;
      }
      if (!command) {
        throw appError("EMPTY_COMMAND", "Command is empty.");
      }
      const builtExpr = buildSkillCallExpression(normalizedCommand, params);
      if (builtExpr) {
        bridgeExpr = builtExpr;
      } else {
        if (params.length) {
          throw appError(
            "COMMAND_PARAMS_INVALID",
            "Command with parameters must be a function name like foo_bar.",
            `Received command: ${command}`
          );
        }
        bridgeExpr = toBridgeExpressionFromCommand(command);
      }
    } else if (target === "expression") {
      const expression = String(payload.expression || "").trim();
      if (!expression) {
        throw appError("EMPTY_EXPRESSION", "SKILL expression is empty.");
      }
      bridgeExpr = expression;
      // 从表达式中提取函数名作为 loadGuard（如 "boomflow_Foo(...)" → "boomflow_Foo"）
      const exprFuncMatch = expression.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*\(/);
      if (exprFuncMatch) {
        loadGuardFunction = exprFuncMatch[1];
      }
    } else if (target === "script") {
      let scriptPath = String(payload.scriptPath || "").trim();
      const inlineScript = String(payload.script || "");
      if (scriptPath) {
        if (!_isExistingFile(scriptPath)) {
          throw appError("SCRIPT_FILE_NOT_FOUND", "Script file does not exist.", scriptPath);
        }
      } else {
        if (!inlineScript.trim()) {
          throw appError("EMPTY_SCRIPT", "SKILL script is empty.");
        }
        const inline = createInlineSkillFile(inlineScript);
        cleanupInlineScript = inline.cleanup;
        scriptPath = inline.filePath;
      }
      bridgeExpr = `load(${toSkillPathLiteral(scriptPath)})`;
    } else {
      throw appError("INVALID_TARGET", "Unsupported execution target.", target);
    }

    const sessionState = await getAllegroSessionState(settings);
    if (!sessionState.allegroRunning) {
      throw appError(
        "NO_ACTIVE_ALLEGRO",
        "Allegro is not running.",
        `Please start Allegro manually, then run: skill load("${ilPath}")`
      );
    }

    _sendLog(
      sessionState.detectedBy === "bridge"
        ? "[session] Detected active Allegro session via bridge."
        : "[session] Detected running Allegro process."
    );

    if (!sessionState.bridgeReady) {
      throw appError(
        "SESSION_BRIDGE_OFFLINE",
        "Allegro is running, but the current session bridge is offline.",
        `In the open Allegro session, run: skill load("${ilPath}")`
      );
    }

    if (!bridgeExpr) {
      throw appError(
        "BRIDGE_EXPR_UNSUPPORTED",
        "This command cannot be converted to bridge expression.",
        "Use expression format (for example: my_func())."
      );
    }

    if (toolFilePath && shouldReloadToolFile) {
      const loadPath = toSkillPathLiteral(toolFilePath);
      bridgeExpr = `progn(${buildToolLoadExpression(loadPath)} ${bridgeExpr})`;
    } else if (toolFilePath || shouldLoadMain) {
      const loadPath = toolFilePath
        ? toSkillPathLiteral(toolFilePath)
        : toSkillPathLiteral(ilPath);
      const loadExpr = toolFilePath
        ? buildToolLoadExpression(loadPath)
        : `load(${loadPath})`;
      bridgeExpr =
        `progn(` +
        `unless(getd('${loadGuardFunction}) ` +
        `${loadExpr}) ` +
        `${bridgeExpr})`;
    }

    _sendLog(`[bridge-api] Execute ${target} in current Allegro session.`);
    const result = await runViaBridge(bridgeExpr, { timeoutMs });
    return { ...result, target };
  } finally {
    if (cleanupInlineScript) {
      cleanupInlineScript();
    }
  }
}

module.exports = {
  init,
  // SKILL 转换工具
  toSkillPath,
  toSkillLiteral,
  toSkillPathLiteral,
  toSkillValueLiteral,
  buildSkillCallExpression,
  normalizeKeyword,
  isSkillNilLike,
  normalizeSkillResultText,
  normalizeSkillResultPath,
  // 桥接操作
  probeAllegroBridge,
  getAllegroSessionState,
  getBridgeStatus,
  runViaBridge,
  executeSkillRequest,
  toBridgeExpressionFromCommand
};
