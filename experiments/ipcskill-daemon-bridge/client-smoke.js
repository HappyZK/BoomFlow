#!/usr/bin/env node
"use strict";

const net = require("net");

function parseArgs(argv) {
  const opts = {
    pipe: process.platform === "win32" ? "boomskill-ipcskill-poc" : "/tmp/boomskill-ipcskill-poc.sock",
    host: "127.0.0.1",
    port: 0,
    timeoutMs: 4000,
    type: "ping",
    expr: ""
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
    if (a === "--eval") {
      opts.type = "eval";
      opts.expr = String(argv[++i] || "");
      continue;
    }
    if (a === "--shutdown") {
      opts.type = "shutdown";
      continue;
    }
    if (a === "--ping") {
      opts.type = "ping";
      continue;
    }
  }

  return opts;
}

function normalizePipePath(pipeArg) {
  const raw = String(pipeArg || "").trim();
  if (process.platform !== "win32") {
    return raw || "/tmp/boomskill-ipcskill-poc.sock";
  }
  if (!raw) {
    return "\\\\.\\pipe\\boomskill-ipcskill-poc";
  }
  if (raw.startsWith("\\\\.\\pipe\\")) {
    return raw;
  }
  return `\\\\.\\pipe\\${raw.replace(/^\\+/, "")}`;
}

function sendRequest(options) {
  return new Promise((resolve, reject) => {
    const id = `req-${Date.now()}-${Math.random().toString(16).slice(2, 10)}`;
    const payload = {
      id,
      type: options.type
    };

    if (options.type === "eval") {
      payload.expr = String(options.expr || "").trim();
      if (!payload.expr) {
        reject(new Error("missing --eval expression"));
        return;
      }
    }

    const connectTarget = options.port > 0
      ? { host: options.host, port: options.port }
      : normalizePipePath(options.pipe);

    const socket = net.createConnection(connectTarget);
    let timer = null;
    let buffer = "";
    let settled = false;

    const finish = (fn) => {
      if (settled) {
        return;
      }
      settled = true;
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      try {
        socket.end();
      } catch {}
      fn();
    };

    timer = setTimeout(() => {
      finish(() => reject(new Error("request_timeout")));
    }, options.timeoutMs);

    socket.on("error", (error) => {
      finish(() => reject(error));
    });

    socket.on("connect", () => {
      socket.write(`${JSON.stringify(payload)}\n`);
    });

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
          continue;
        }
        if (String(parsed.id || "") === id || !parsed.id) {
          finish(() => resolve(parsed));
          return;
        }
      }
    });
  });
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const result = await sendRequest(options);
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  if (!result.ok) {
    process.exitCode = 2;
  }
}

main().catch((error) => {
  process.stderr.write(`[client-smoke] ${error && error.message ? error.message : error}\n`);
  process.exit(1);
});
