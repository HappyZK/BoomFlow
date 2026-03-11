/**
 * bridge-capture.cjs — Capture 桥接逻辑
 *
 * 提供 OrCAD Capture bridge 的 probe、run、status 功能。
 * 依赖 bridge-comm.cjs 进行底层 TCP 通信。
 */

const { appError } = require("./utils.cjs");
const {
  BRIDGE_PROBE_TIMEOUT_MS,
  createBridgeRequestId,
  extractBridgeSignature,
  sendJsonLineRequest,
  isBridgeProbeOfflineCode,
  getBridgeProbeErrorDetail
} = require("./bridge-comm.cjs");

const CAPTURE_BRIDGE_SIGNATURE = "boomskill-capture-bridge";

// 由 init() 注入的外部依赖
let _sendLog = () => {};
let _getCaptureBridgeTcpPort = () => 8331;
let _readSettings = () => ({ allegroExe: "", captureExe: "" });
let _isCaptureProcessRunning = async () => false;

/**
 * 注入外部依赖。必须在使用其他函数前调用。
 */
function init(deps) {
  if (deps.sendLog) _sendLog = deps.sendLog;
  if (deps.getCaptureBridgeTcpPort) _getCaptureBridgeTcpPort = deps.getCaptureBridgeTcpPort;
  if (deps.readSettings) _readSettings = deps.readSettings;
  if (deps.isCaptureProcessRunning) _isCaptureProcessRunning = deps.isCaptureProcessRunning;
}

async function probeCaptureBridge() {
  const port = _getCaptureBridgeTcpPort();
  const requestId = createBridgeRequestId();
  try {
    const response = await sendJsonLineRequest(
      port,
      { id: requestId, command: "ping", params: {} },
      {
        timeoutMs: BRIDGE_PROBE_TIMEOUT_MS,
        timeoutCode: "CAPTURE_BRIDGE_PROBE_TIMEOUT",
        timeoutMessage: "Capture bridge probe timed out.",
        connectionCode: "CAPTURE_BRIDGE_PROBE_CONNECTION_ERROR",
        connectionMessage: "Failed to connect to Capture bridge port.",
        parseCode: "CAPTURE_BRIDGE_PROBE_PARSE_ERROR",
        parseMessage: "Failed to parse Capture bridge probe response.",
        disconnectedCode: "CAPTURE_BRIDGE_PROBE_DISCONNECTED",
        disconnectedMessage: "Capture bridge probe disconnected unexpectedly."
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
        detail: String(response.message || response.error || "Unknown Capture bridge probe error.")
      };
    }

    const signature = extractBridgeSignature(response.result);
    if (signature !== CAPTURE_BRIDGE_SIGNATURE) {
      return {
        ready: false,
        reason: "unexpected",
        mode: "unknown",
        detail: `127.0.0.1:${port} is reachable but not BoomSkill Capture bridge (signature=${signature || "empty"}).`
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

async function getCaptureBridgeStatus(settings) {
  settings = settings || _readSettings();
  const bridgeProbe = await probeCaptureBridge();
  return {
    bridgeReady: Boolean(bridgeProbe.ready),
    captureRunning: await _isCaptureProcessRunning(settings),
    mode: bridgeProbe.ready ? "tcp" : "unknown"
  };
}

async function runViaCaptureBridge(commandObj, { timeoutMs = 45000 } = {}) {
  const tcpPort = _getCaptureBridgeTcpPort();
  const bridgeProbe = await probeCaptureBridge();
  if (!bridgeProbe.ready) {
    if (bridgeProbe.reason === "unexpected") {
      throw appError(
        "CAPTURE_BRIDGE_PORT_CONFLICT",
        "Capture bridge port is occupied by another service.",
        bridgeProbe.detail || `Expected BoomSkill Capture bridge on 127.0.0.1:${tcpPort}.`
      );
    }
    throw appError(
      "CAPTURE_BRIDGE_OFFLINE",
      "OrCAD Capture bridge is offline.",
      `Please load capture_bridge.tcl in OrCAD Capture Command Window (127.0.0.1:${tcpPort}).`
    );
  }

  const requestId = createBridgeRequestId();
  _sendLog(`[capture-bridge] Sending request: ${requestId}`);
  const response = await sendJsonLineRequest(
    tcpPort,
    {
      id: requestId,
      command: String(commandObj && commandObj.command ? commandObj.command : "").trim(),
      params: commandObj && commandObj.params && typeof commandObj.params === "object"
        ? commandObj.params
        : {}
    },
    {
      timeoutMs,
      timeoutCode: "CAPTURE_BRIDGE_TIMEOUT",
      timeoutMessage: "Capture bridge request timed out.",
      connectionCode: "CAPTURE_BRIDGE_CONNECTION_ERROR",
      connectionMessage: "Failed to connect to Capture bridge.",
      parseCode: "CAPTURE_BRIDGE_PARSE_ERROR",
      parseMessage: "Failed to parse Capture bridge response.",
      disconnectedCode: "CAPTURE_BRIDGE_DISCONNECTED",
      disconnectedMessage: "Capture bridge disconnected unexpectedly."
    }
  );

  if (!response || response.id !== requestId) {
    throw appError(
      "CAPTURE_BRIDGE_PROTOCOL_MISMATCH",
      "Unexpected Capture bridge response id.",
      `Expected ${requestId}, got ${String(response && response.id ? response.id : "(empty)")}`
    );
  }
  if (response.error) {
    throw appError(
      response.error,
      "Capture bridge error",
      response.message || "Unknown error"
    );
  }

  _sendLog(`[capture-bridge] Request done: ${requestId}`);
  return {
    ok: true,
    via: "capture-bridge",
    status: response.status || "OK",
    result: response.result
  };
}

module.exports = {
  init,
  probeCaptureBridge,
  getCaptureBridgeStatus,
  runViaCaptureBridge
};
