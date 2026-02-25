#!/usr/bin/env node
"use strict";

const fs = require("fs");
const net = require("net");

function parseArgs(argv) {
  const opts = {
    pipe: process.platform === "win32" ? "boomskill-ipcskill-poc" : "/tmp/boomskill-ipcskill-poc.sock",
    host: "127.0.0.1",
    port: 0,
    timeoutMs: 5000,
    idleMs: 30
  };

  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === "--pipe") {
      opts.pipe = String(argv[++i] || opts.pipe);
      continue;
    }
    if (a === "--host") {
      opts.host = String(argv[++i] || opts.host);
      continue;
    }
    if (a === "--port") {
      const v = Number(argv[++i]);
      if (Number.isFinite(v) && v >= 0) {
        opts.port = Math.floor(v);
      }
      continue;
    }
    if (a === "--timeout-ms") {
      const v = Number(argv[++i]);
      if (Number.isFinite(v) && v >= 100) {
        opts.timeoutMs = Math.floor(v);
      }
      continue;
    }
    if (a === "--idle-ms") {
      const v = Number(argv[++i]);
      if (Number.isFinite(v) && v >= 5) {
        opts.idleMs = Math.floor(v);
      }
      continue;
    }
  }

  return opts;
}

function normalizePipePath(pipeArg) {
  const raw = String(pipeArg || "").trim();
  if (!raw) {
    return process.platform === "win32" ? "\\\\.\\pipe\\boomskill-ipcskill-poc" : "/tmp/boomskill-ipcskill-poc.sock";
  }
  if (process.platform === "win32") {
    if (raw.startsWith("\\\\.\\pipe\\")) {
      return raw;
    }
    return `\\\\.\\pipe\\${raw.replace(/^\\+/, "")}`;
  }
  return raw;
}

class SkillEvalChannel {
  constructor({ timeoutMs, idleMs }) {
    this.defaultTimeoutMs = timeoutMs;
    this.defaultIdleMs = idleMs;
    this.available = false;
    this.queue = Promise.resolve();
    this.pending = null;

    try {
      fs.fstatSync(3);
      fs.fstatSync(4);
      this.cmdStream = fs.createWriteStream(null, { fd: 3, autoClose: false });
      this.resStream = fs.createReadStream(null, { fd: 4, autoClose: false });
      this.available = true;
      this.cmdStream.on("error", (error) => {
        this.available = false;
        this.failPending(error);
      });
      this.resStream.on("data", (chunk) => this.onResultData(chunk));
      this.resStream.on("error", (error) => {
        this.available = false;
        this.failPending(error);
      });
      this.resStream.on("end", () => {
        this.available = false;
        this.failPending(new Error("skill_result_channel_ended"));
      });
    } catch {
      this.available = false;
    }
  }

  failPending(error) {
    if (!this.pending) {
      return;
    }
    const pending = this.pending;
    this.pending = null;
    clearTimeout(pending.timeoutTimer);
    clearTimeout(pending.idleTimer);
    pending.reject(error);
  }

  onResultData(chunk) {
    if (!this.pending) {
      return;
    }
    const pending = this.pending;
    pending.chunks.push(Buffer.from(chunk));
    clearTimeout(pending.idleTimer);
    pending.idleTimer = setTimeout(() => {
      if (this.pending !== pending) {
        return;
      }
      this.pending = null;
      clearTimeout(pending.timeoutTimer);
      const payload = Buffer.concat(pending.chunks).toString("utf8").trim();
      pending.resolve(payload);
    }, pending.idleMs);
  }

  evaluate(expr, timeoutMs = this.defaultTimeoutMs) {
    const safeExpr = String(expr || "").trim();
    if (!safeExpr) {
      return Promise.reject(new Error("empty_skill_expression"));
    }
    if (!this.available) {
      return Promise.reject(new Error("skill_channel_unavailable_fd3_fd4"));
    }

    this.queue = this.queue.then(() => this.evaluateOnce(safeExpr, timeoutMs));
    return this.queue;
  }

  evaluateOnce(expr, timeoutMs) {
    if (this.pending) {
      return Promise.reject(new Error("skill_channel_reentrancy_not_supported"));
    }

    return new Promise((resolve, reject) => {
      const pending = {
        chunks: [],
        idleMs: this.defaultIdleMs,
        idleTimer: null,
        timeoutTimer: null,
        resolve,
        reject
      };

      pending.timeoutTimer = setTimeout(() => {
        if (this.pending === pending) {
          this.pending = null;
          clearTimeout(pending.idleTimer);
          reject(new Error("skill_eval_timeout"));
        }
      }, timeoutMs);

      this.pending = pending;
      try {
        this.cmdStream.write(`${expr}\n`, "utf8", (error) => {
          if (!error) {
            return;
          }
          this.available = false;
          if (this.pending === pending) {
            this.pending = null;
            clearTimeout(pending.timeoutTimer);
            clearTimeout(pending.idleTimer);
          }
          reject(error);
        });
      } catch (error) {
        this.available = false;
        if (this.pending === pending) {
          this.pending = null;
          clearTimeout(pending.timeoutTimer);
          clearTimeout(pending.idleTimer);
        }
        reject(error);
      }
    });
  }
}

function writeLine(socket, payload) {
  socket.write(`${JSON.stringify(payload)}\n`);
}

async function handleRequest(channel, socket, request) {
  const id = String(request && request.id ? request.id : `req-${Date.now()}`);
  const type = String(request && request.type ? request.type : "").trim().toLowerCase();

  if (type === "ping") {
    writeLine(socket, {
      id,
      ok: true,
      type,
      ts: Date.now(),
      skillChannel: channel.available ? "attached" : "unavailable"
    });
    return;
  }

  if (type === "eval") {
    const expr = String(request && request.expr ? request.expr : "").trim();
    if (!expr) {
      writeLine(socket, { id, ok: false, type, error: "EMPTY_EXPR" });
      return;
    }

    try {
      const result = await channel.evaluate(expr, Number(request.timeoutMs) || channel.defaultTimeoutMs);
      writeLine(socket, { id, ok: true, type, result });
    } catch (error) {
      writeLine(socket, {
        id,
        ok: false,
        type,
        error: "EVAL_FAILED",
        detail: error && error.message ? String(error.message) : "unknown"
      });
    }
    return;
  }

  if (type === "shutdown") {
    writeLine(socket, { id, ok: true, type });
    setTimeout(() => process.exit(0), 20);
    return;
  }

  writeLine(socket, { id, ok: false, error: "UNSUPPORTED_TYPE", detail: type || "(empty)" });
}

function parseJsonLines(socket, onMessage) {
  let buffer = "";
  socket.on("data", (chunk) => {
    buffer += chunk.toString("utf8");
    while (true) {
      const idx = buffer.indexOf("\n");
      if (idx < 0) {
        break;
      }
      const line = buffer.slice(0, idx).trim();
      buffer = buffer.slice(idx + 1);
      if (!line) {
        continue;
      }
      let parsed = null;
      try {
        parsed = JSON.parse(line);
      } catch {
        writeLine(socket, { ok: false, error: "INVALID_JSON", detail: line.slice(0, 160) });
        continue;
      }
      onMessage(parsed);
    }
  });
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const channel = new SkillEvalChannel(options);

  const server = net.createServer((socket) => {
    socket.setEncoding("utf8");
    parseJsonLines(socket, (request) => {
      handleRequest(channel, socket, request).catch((error) => {
        writeLine(socket, {
          id: String(request && request.id ? request.id : "unknown"),
          ok: false,
          error: "INTERNAL_ERROR",
          detail: error && error.message ? String(error.message) : "unknown"
        });
      });
    });
  });

  server.on("error", (error) => {
    process.stderr.write(`[ipcskill-daemon] server error: ${error.message}\n`);
  });

  if (options.port > 0) {
    server.listen(options.port, options.host, () => {
      process.stdout.write(`LISTEN tcp ${options.host}:${options.port} skill=${channel.available ? "attached" : "missing"}\n`);
    });
    return;
  }

  const pipePath = normalizePipePath(options.pipe);
  if (process.platform !== "win32") {
    try {
      if (fs.existsSync(pipePath)) {
        fs.unlinkSync(pipePath);
      }
    } catch {}
  }

  server.listen(pipePath, () => {
    process.stdout.write(`LISTEN pipe ${pipePath} skill=${channel.available ? "attached" : "missing"}\n`);
  });
}

main().catch((error) => {
  process.stderr.write(`[ipcskill-daemon] fatal: ${error && error.stack ? error.stack : error}\n`);
  process.exit(1);
});
