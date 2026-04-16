#!/usr/bin/env node
/**
 * Allegro TCP bridge server.
 *
 * Started by Allegro SKILL via ipcBeginProcess.
 * Responsibilities:
 * 1. Bind a local TCP port from a small candidate pool.
 * 2. Authenticate each client with challenge + HMAC.
 * 3. Forward execute requests to SKILL via stdout as REQUEST:<id>:<expr>
 * 4. Receive SKILL responses on stdin and return them to the TCP client.
 */

const crypto = require("crypto");
const net = require("net");
const readline = require("readline");

const BRIDGE_SIGNATURE = "boomflow-allegro-bridge";
const BRIDGE_HMAC_KEY = "boomflow-bridge-hmac-v1-9f3a7c2e8d1b";

function readArgValue(flag) {
  const index = process.argv.indexOf(flag);
  if (index === -1 || index + 1 >= process.argv.length) {
    return "";
  }
  return String(process.argv[index + 1] || "").trim();
}

const BRIDGE_INSTANCE_ID = readArgValue("--instance-id") || `bridge-instance-${process.pid}`;
const DESIGN_NAME = readArgValue("--design-name") || "unnamed.brd";
const PORT_START = parseInt(process.env.BOOMFLOW_TCP_PORT_START || "8331", 10);
const PORT_END = parseInt(process.env.BOOMFLOW_TCP_PORT_END || "8345", 10);
const RESERVED_PORTS = new Set();

let server = null;
let activePort = 0;
let shuttingDown = false;
let resolvedDesignName = null;

const pendingRequests = new Map();
const socketAuthState = new WeakMap();

function candidatePorts() {
  const ports = [];
  for (let port = PORT_START; port <= PORT_END; port += 1) {
    if (RESERVED_PORTS.has(port)) {
      continue;
    }
    ports.push(port);
  }
  return ports;
}

function generateChallenge() {
  return crypto.randomBytes(16).toString("hex");
}

function computeHmac(challenge) {
  return crypto.createHmac("sha256", BRIDGE_HMAC_KEY).update(challenge).digest("hex");
}

function closeAllSockets() {
  for (const pending of pendingRequests.values()) {
    try {
      pending.socket.destroy();
    } catch {}
  }
  pendingRequests.clear();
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

function resolveDisplayDesignName() {
  if (resolvedDesignName) {
    return resolvedDesignName;
  }
  const normalized = String(DESIGN_NAME || "").trim();
  if (normalized && normalized.toLowerCase() !== "unnamed.brd") {
    return normalized;
  }
  return normalized || "unnamed.brd";
}

function createServer() {
  server = net.createServer((socket) => {
    const clientAddr = `${socket.remoteAddress}:${socket.remotePort}`;
    process.stderr.write(`[tcp-bridge] client connected ${clientAddr}\n`);

    const challenge = generateChallenge();
    socketAuthState.set(socket, { authenticated: false, challenge });
    socket.write(`${JSON.stringify({ challenge })}\n`);

    let buffer = "";

    socket.on("data", (chunk) => {
      buffer += chunk.toString();

      let newlineIndex = buffer.indexOf("\n");
      while (newlineIndex !== -1) {
        const line = buffer.slice(0, newlineIndex);
        buffer = buffer.slice(newlineIndex + 1);
        newlineIndex = buffer.indexOf("\n");

        if (!String(line || "").trim()) {
          continue;
        }

        try {
          const request = JSON.parse(line);
          const requestId = String(request.id || "").trim();
          const command = String(request.command || "").trim();
          const timeout = Number.isFinite(request.timeout) ? Math.max(200, Number(request.timeout)) : 45000;

          if (!requestId || !command) {
            socket.write(`${JSON.stringify({
              id: requestId || "unknown",
              error: "INVALID_REQUEST",
              message: "Missing id or command"
            })}\n`);
            continue;
          }

          const authState = socketAuthState.get(socket);
          if (!authState || !authState.authenticated) {
            const expectedHmac = computeHmac(authState ? authState.challenge : "");
            if (!request.hmac || request.hmac !== expectedHmac) {
              socket.write(`${JSON.stringify({
                id: requestId,
                error: "AUTH_FAILED",
                message: "Challenge-response authentication failed"
              })}\n`);
              socket.destroy();
              return;
            }
            authState.authenticated = true;
            process.stderr.write(`[tcp-bridge] client authenticated ${clientAddr}\n`);
          }

          if (command.toLowerCase() === "ping") {
            socket.write(`${JSON.stringify({
              id: requestId,
              status: "OK",
              result: {
                pong: true,
                bridge: BRIDGE_SIGNATURE,
                port: activePort,
                instanceId: BRIDGE_INSTANCE_ID,
                nodePid: process.pid,
                designName: resolveDisplayDesignName()
              }
            })}\n`);
            continue;
          }

          pendingRequests.set(requestId, {
            socket,
            timestamp: Date.now(),
            timeout
          });
          process.stderr.write(`[tcp-bridge] request ${requestId}\n`);
          process.stdout.write(`REQUEST:${requestId}:${command}\n`);
        } catch (error) {
          socket.write(`${JSON.stringify({
            id: "parse-error",
            error: "PARSE_ERROR",
            message: error.message
          })}\n`);
        }
      }
    });

    socket.on("error", (error) => {
      process.stderr.write(`[tcp-bridge] socket error ${error.message}\n`);
    });

    socket.on("close", () => {
      process.stderr.write(`[tcp-bridge] client disconnected ${clientAddr}\n`);
      for (const [requestId, pending] of pendingRequests.entries()) {
        if (pending.socket === socket) {
          pendingRequests.delete(requestId);
        }
      }
    });
  });

  server.on("error", (error) => {
    if (error && error.code === "EADDRINUSE") {
      return;
    }
    process.stderr.write(`[tcp-bridge] server error ${error.message}\n`);
  });
}

function tryListen(ports, index = 0) {
  if (index >= ports.length) {
    process.stderr.write("[tcp-bridge] no available port in pool\n");
    process.exit(1);
    return;
  }

  const port = ports[index];
  createServer();
  server.once("error", (error) => {
    if (error && error.code === "EADDRINUSE") {
      server.close();
      server = null;
      tryListen(ports, index + 1);
      return;
    }
    process.exit(1);
  });

  server.listen(port, "127.0.0.1", () => {
    activePort = port;
    process.stdout.write(`READY:${port}\n`);
    process.stderr.write(`[tcp-bridge] listening ${port}\n`);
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

  // Handle design name notification from SKILL: NOTIFY:designName:xxx
  const notifyMatch = trimmed.match(/^NOTIFY:designName:(.+)$/);
  if (notifyMatch) {
    const name = notifyMatch[1].trim();
    if (name && name.toLowerCase() !== "unnamed.brd") {
      resolvedDesignName = name;
      process.stderr.write(`[tcp-bridge] design name updated: ${name}\n`);
    }
    return;
  }

  const match = trimmed.match(/^RESPONSE:([^:]+):([^:]+):(.*)$/);
  if (!match) {
    process.stderr.write(`[tcp-bridge] invalid response format ${trimmed}\n`);
    return;
  }

  const [, requestId, status, result] = match;
  const pending = pendingRequests.get(requestId);
  if (!pending) {
    process.stderr.write(`[tcp-bridge] no pending request ${requestId}\n`);
    return;
  }

  pendingRequests.delete(requestId);
  if (pending.socket && pending.socket.writable) {
    pending.socket.write(`${JSON.stringify({
      id: requestId,
      status,
      result
    })}\n`);
    process.stderr.write(`[tcp-bridge] response ${requestId} ${String(status).trim()}\n`);
  }
});

stdinInterface.on("close", () => {
  process.stderr.write("[tcp-bridge] stdin closed\n");
  shutdown();
});

process.stdin.on("end", () => {
  process.stderr.write("[tcp-bridge] stdin end\n");
  shutdown();
});

process.stdin.on("close", () => {
  process.stderr.write("[tcp-bridge] stdin stream closed\n");
  shutdown();
});

setInterval(() => {
  const now = Date.now();
  for (const [requestId, pending] of pendingRequests.entries()) {
    if (now - pending.timestamp <= pending.timeout) {
      continue;
    }
    if (pending.socket && pending.socket.writable) {
      pending.socket.write(`${JSON.stringify({
        id: requestId,
        error: "TIMEOUT",
        message: "Request timed out"
      })}\n`);
    }
    pendingRequests.delete(requestId);
    process.stderr.write(`[tcp-bridge] timeout ${requestId}\n`);
  }
}, 1000);

process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);

tryListen(candidatePorts());
