#!/usr/bin/env node
/**
 * Capture TCP router.
 *
 * Started by capture_bridge.tcl through a bidirectional pipe. The router owns
 * the public TCP port and answers heartbeat requests itself, while DBO commands
 * are forwarded to Capture Tcl over stdio and executed serially there.
 */

const crypto = require("crypto");
const net = require("net");
const readline = require("readline");

const BRIDGE_SIGNATURE = "boomflow-capture-bridge";
const BRIDGE_HMAC_KEY = "boomflow-bridge-hmac-v1-9f3a7c2e8d1b";

function readArgValue(flag) {
  const index = process.argv.indexOf(flag);
  if (index === -1 || index + 1 >= process.argv.length) {
    return "";
  }
  return String(process.argv[index + 1] || "").trim();
}

function readPort() {
  const raw = readArgValue("--port") || process.env.BOOMFLOW_CAPTURE_TCP_PORT || "8330";
  const value = Number.parseInt(raw, 10);
  return Number.isFinite(value) && value > 0 ? value : 8330;
}

const BRIDGE_INSTANCE_ID = readArgValue("--instance-id") || `capture-router-${process.pid}`;
const ACTIVE_PORT = readPort();

let server = null;
let shuttingDown = false;
let activeRequestId = null;
let activeCommand = "";

const pendingRequests = new Map();
const queuedRequestIds = [];
const socketAuthState = new WeakMap();

function generateChallenge() {
  return crypto.randomBytes(16).toString("hex");
}

function computeHmac(challenge) {
  return crypto.createHmac("sha256", BRIDGE_HMAC_KEY).update(challenge).digest("hex");
}

function isBusy() {
  return Boolean(activeRequestId) || queuedRequestIds.some((requestId) => pendingRequests.has(requestId));
}

function pendingCount() {
  return pendingRequests.size;
}

function statusResult() {
  return {
    pong: true,
    bridge: BRIDGE_SIGNATURE,
    mode: "router",
    port: ACTIVE_PORT,
    instanceId: BRIDGE_INSTANCE_ID,
    nodePid: process.pid,
    busy: isBusy(),
    activeCommand,
    pendingCount: pendingCount()
  };
}

function writeSocketJson(socket, payload) {
  if (!socket || !socket.writable) {
    return;
  }
  socket.write(`${JSON.stringify(payload)}\n`);
}

function writeTimeout(pending) {
  writeSocketJson(pending.socket, {
    id: pending.requestId,
    error: "CAPTURE_BRIDGE_TIMEOUT",
    message: "Capture bridge request timed out."
  });
}

function clearActiveRequest(requestId) {
  if (activeRequestId === requestId) {
    activeRequestId = null;
    activeCommand = "";
    return true;
  }
  return false;
}

function closeAllSockets() {
  for (const pending of pendingRequests.values()) {
    try {
      pending.socket.destroy();
    } catch {}
  }
  pendingRequests.clear();
  queuedRequestIds.length = 0;
}

function shutdown() {
  if (shuttingDown) {
    return;
  }
  shuttingDown = true;
  closeAllSockets();
  if (server) {
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 500);
    return;
  }
  process.exit(0);
}

function enqueueRequest(socket, request, timeout) {
  const requestId = String(request.id || "").trim();
  const command = String(request.command || "").trim();
  const params = request.params && typeof request.params === "object" ? request.params : {};
  const payload = JSON.stringify({ id: requestId, command, params });

  pendingRequests.set(requestId, {
    socket,
    requestId,
    command,
    payload,
    timeout,
    timestamp: Date.now(),
    active: false
  });
  queuedRequestIds.push(requestId);
  process.stderr.write(`[capture-router] queued ${requestId} ${command}\n`);
  processQueue();
}

function processQueue() {
  if (shuttingDown || activeRequestId) {
    return;
  }

  while (queuedRequestIds.length > 0) {
    const requestId = queuedRequestIds.shift();
    const pending = pendingRequests.get(requestId);
    if (!pending) {
      continue;
    }

    pending.active = true;
    activeRequestId = requestId;
    activeCommand = pending.command;
    process.stdout.write(`REQUEST:${requestId}:${pending.payload}\n`);
    process.stderr.write(`[capture-router] forwarded ${requestId} ${pending.command}\n`);
    return;
  }

  activeCommand = "";
}

function handleRequest(socket, request) {
  const requestId = String(request.id || "").trim();
  const command = String(request.command || "").trim();
  const timeout = Number.isFinite(request.timeout)
    ? Math.max(200, Number(request.timeout))
    : 45000;

  if (!requestId || !command) {
    writeSocketJson(socket, {
      id: requestId || "unknown",
      error: "INVALID_REQUEST",
      message: "Missing id or command."
    });
    return;
  }

  const authState = socketAuthState.get(socket);
  if (!authState || !authState.authenticated) {
    const expectedHmac = computeHmac(authState ? authState.challenge : "");
    if (!request.hmac || request.hmac !== expectedHmac) {
      writeSocketJson(socket, {
        id: requestId,
        error: "AUTH_FAILED",
        message: "Challenge-response authentication failed."
      });
      socket.destroy();
      return;
    }
    authState.authenticated = true;
  }

  const normalizedCommand = command.toLowerCase();
  if (normalizedCommand === "ping" || normalizedCommand === "status") {
    writeSocketJson(socket, {
      id: requestId,
      status: "OK",
      result: statusResult()
    });
    return;
  }

  if (pendingRequests.has(requestId)) {
    writeSocketJson(socket, {
      id: requestId,
      error: "DUPLICATE_REQUEST",
      message: "Duplicate request id."
    });
    return;
  }

  enqueueRequest(socket, request, timeout);
}

function createServer() {
  server = net.createServer((socket) => {
    const challenge = generateChallenge();
    socketAuthState.set(socket, { authenticated: false, challenge });
    socket.write(`${JSON.stringify({ challenge })}\n`);

    let buffer = "";
    socket.on("data", (chunk) => {
      buffer += chunk.toString("utf8");

      let newlineIndex = buffer.indexOf("\n");
      while (newlineIndex !== -1) {
        const line = buffer.slice(0, newlineIndex).trim();
        buffer = buffer.slice(newlineIndex + 1);
        newlineIndex = buffer.indexOf("\n");

        if (!line) {
          continue;
        }

        try {
          handleRequest(socket, JSON.parse(line));
        } catch (error) {
          writeSocketJson(socket, {
            id: "parse-error",
            error: "PARSE_ERROR",
            message: error.message
          });
        }
      }
    });

    socket.on("close", () => {
      for (const [requestId, pending] of pendingRequests.entries()) {
        if (pending.socket !== socket || pending.active) {
          continue;
        }
        pendingRequests.delete(requestId);
      }
    });

    socket.on("error", (error) => {
      process.stderr.write(`[capture-router] socket error ${error.message}\n`);
    });
  });

  server.on("error", (error) => {
    process.stderr.write(`[capture-router] server error ${error.message}\n`);
    process.exit(1);
  });

  server.listen(ACTIVE_PORT, "127.0.0.1", () => {
    process.stdout.write(`READY:${ACTIVE_PORT}\n`);
    process.stderr.write(`[capture-router] listening ${ACTIVE_PORT}\n`);
  });
}

const stdinInterface = readline.createInterface({
  input: process.stdin,
  terminal: false
});

stdinInterface.on("line", (line) => {
  const trimmed = String(line || "").trim();
  if (!trimmed) {
    return;
  }

  const match = trimmed.match(/^RESPONSE:([^:]+):(.*)$/);
  if (!match) {
    process.stderr.write(`[capture-router] invalid backend line ${trimmed}\n`);
    return;
  }

  const [, requestId, responseJson] = match;
  const pending = pendingRequests.get(requestId);
  if (activeRequestId === requestId) {
    clearActiveRequest(requestId);
  }

  if (pending && pending.socket && pending.socket.writable) {
    pending.socket.write(`${responseJson}\n`);
  }
  pendingRequests.delete(requestId);
  process.stderr.write(`[capture-router] response ${requestId}\n`);
  processQueue();
});

stdinInterface.on("close", shutdown);
process.stdin.on("end", shutdown);
process.stdin.on("close", shutdown);

setInterval(() => {
  const now = Date.now();
  for (const [requestId, pending] of pendingRequests.entries()) {
    if (now - pending.timestamp <= pending.timeout) {
      continue;
    }
    writeTimeout(pending);
    pendingRequests.delete(requestId);
    if (!pending.active && clearActiveRequest(requestId)) {
      processQueue();
    }
    process.stderr.write(`[capture-router] timeout ${requestId}\n`);
  }
}, 1000);

process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);

createServer();
