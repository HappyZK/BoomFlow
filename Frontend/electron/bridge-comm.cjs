/**
 * bridge-comm.cjs — TCP 桥接通信核心
 *
 * 提供 JSON-line 协议的 TCP 通信与 Challenge-Response HMAC 认证。
 * 被 bridge-allegro.cjs 和 bridge-capture.cjs 共同依赖。
 */

const crypto = require("crypto");
const net = require("net");
const { toFiniteNumber, appError } = require("./utils.cjs");

/**
 * 共享 HMAC 密钥 — 与 tcp_bridge_server.js 中的 BRIDGE_HMAC_KEY 保持一致。
 * 用于 Challenge-Response 握手，防止非授权进程连接桥接端口。
 */
const BRIDGE_HMAC_KEY = "boomskill-bridge-hmac-v1-9f3a7c2e8d1b";

const BRIDGE_PROBE_TIMEOUT_MS = 1200;

function createBridgeRequestId() {
  return `${Date.now()}-${Math.random().toString(16).slice(2, 10)}`;
}

function computeBridgeHmac(challenge) {
  return crypto.createHmac("sha256", BRIDGE_HMAC_KEY).update(challenge).digest("hex");
}

function extractBridgeSignature(result) {
  if (result && typeof result === "object") {
    const fromBridge = String(result.bridge || "").trim().toLowerCase();
    if (fromBridge) {
      return fromBridge;
    }
    const fromSignature = String(result.signature || "").trim().toLowerCase();
    if (fromSignature) {
      return fromSignature;
    }
  }
  if (typeof result === "string") {
    return result.trim().toLowerCase();
  }
  return "";
}

/**
 * 向 TCP bridge 发送 JSON 请求，内置 Challenge-Response HMAC 握手。
 *
 * 协议流程：
 *  1. 连接后，server 先发送 {"challenge":"<hex>"}\n
 *  2. 客户端计算 HMAC-SHA256(challenge, BRIDGE_HMAC_KEY)，附加到首条请求中
 *  3. server 验证 HMAC 后正常处理请求并返回响应
 */
function sendJsonLineRequest(port, requestPayload, options = {}) {
  const normalizedPort = Number(port);
  if (!Number.isInteger(normalizedPort) || normalizedPort <= 0 || normalizedPort > 65535) {
    return Promise.reject(
      appError("BRIDGE_PORT_INVALID", "Bridge TCP port is invalid.", String(port))
    );
  }

  const timeoutMs = Math.max(200, toFiniteNumber(options.timeoutMs, 45000));
  const timeoutCode = String(options.timeoutCode || "BRIDGE_TIMEOUT");
  const timeoutMessage = String(options.timeoutMessage || "Bridge request timed out.");
  const connectionCode = String(options.connectionCode || "BRIDGE_CONNECTION_ERROR");
  const connectionMessage = String(options.connectionMessage || "Failed to connect to bridge.");
  const parseCode = String(options.parseCode || "BRIDGE_PARSE_ERROR");
  const parseMessage = String(options.parseMessage || "Failed to parse bridge response.");
  const disconnectedCode = String(options.disconnectedCode || "BRIDGE_DISCONNECTED");
  const disconnectedMessage = String(
    options.disconnectedMessage || "Bridge disconnected unexpectedly."
  );

  return new Promise((resolve, reject) => {
    const client = net.connect(normalizedPort, "127.0.0.1");
    let responseBuffer = "";
    let timer = null;
    let settled = false;
    let authenticated = false; // 是否已完成握手并发送请求

    const finish = (fn) => {
      if (settled) {
        return;
      }
      settled = true;
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      client.destroy();
      fn();
    };

    timer = setTimeout(() => {
      finish(() =>
        reject(
          appError(timeoutCode, timeoutMessage, `127.0.0.1:${normalizedPort}`)
        )
      );
    }, timeoutMs);

    client.on("data", (chunk) => {
      responseBuffer += chunk.toString();

      let newlineIndex = responseBuffer.indexOf("\n");
      while (newlineIndex !== -1) {
        const line = responseBuffer.slice(0, newlineIndex);
        responseBuffer = responseBuffer.slice(newlineIndex + 1);
        newlineIndex = responseBuffer.indexOf("\n");

        if (!String(line || "").trim()) {
          continue;
        }

        try {
          const parsed = JSON.parse(line);

          // 第一条消息：server 发送的 challenge
          if (!authenticated && parsed.challenge) {
            const hmac = computeBridgeHmac(parsed.challenge);
            const payload = Object.assign({}, requestPayload, { hmac });
            client.write(`${JSON.stringify(payload)}\n`);
            authenticated = true;
            continue;
          }

          // 后续消息：实际的业务响应
          finish(() => resolve(parsed));
          return;
        } catch (error) {
          finish(() =>
            reject(
              appError(parseCode, parseMessage, error.message)
            )
          );
          return;
        }
      }
    });

    client.on("error", (error) => {
      finish(() =>
        reject(
          appError(connectionCode, connectionMessage, error.message)
        )
      );
    });

    client.on("end", () => {
      finish(() =>
        reject(
          appError(disconnectedCode, disconnectedMessage, `127.0.0.1:${normalizedPort}`)
        )
      );
    });
  });
}

function isBridgeProbeOfflineCode(code) {
  const normalized = String(code || "").trim().toUpperCase();
  return (
    normalized.endsWith("_CONNECTION_ERROR") ||
    normalized.endsWith("_TIMEOUT") ||
    normalized.endsWith("_DISCONNECTED")
  );
}

function getBridgeProbeErrorDetail(error, fallback = "") {
  const detail = String(error && error.detail ? error.detail : "").trim();
  if (detail) {
    return detail;
  }
  const message = String(error && error.message ? error.message : "").trim();
  if (message) {
    return message;
  }
  return String(fallback || "").trim();
}

module.exports = {
  BRIDGE_PROBE_TIMEOUT_MS,
  createBridgeRequestId,
  extractBridgeSignature,
  sendJsonLineRequest,
  isBridgeProbeOfflineCode,
  getBridgeProbeErrorDetail
};
