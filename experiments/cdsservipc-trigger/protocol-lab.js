const { spawn } = require("child_process");
const net = require("net");

const exePath = "D:\\Cadence\\SPB_17.2\\tools\\bin\\cdsServIpc.exe";

function parseArgs(argv) {
  const result = {
    cmd: "test",
    useX: true,
    durationMs: 6000,
    debugServ: "",
    logFile: "",
    skillProcFlag: false,
    skillProc: "",
    skillIn: "",
    skillOut: "",
    sends: [] // {type:'payload'|'pair', code:number, value?:number, payload?:string}
  };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === "--cmd") {
      result.cmd = String(argv[++i] || "");
      continue;
    }
    if (a === "--no-x") {
      result.useX = false;
      continue;
    }
    if (a === "--duration") {
      result.durationMs = Math.max(500, Number(argv[++i] || 0) || 6000);
      continue;
    }
    if (a === "--debug-serv") {
      result.debugServ = String(argv[++i] || "");
      continue;
    }
    if (a === "--log") {
      result.logFile = String(argv[++i] || "");
      continue;
    }
    if (a === "--skill-proc") {
      result.skillProc = String(argv[++i] || "");
      continue;
    }
    if (a === "--skill-proc-flag") {
      result.skillProcFlag = true;
      continue;
    }
    if (a === "--skill-io") {
      // format: inPath:outPath
      const spec = String(argv[++i] || "");
      const idx = spec.indexOf(":");
      if (idx > 0) {
        result.skillIn = spec.slice(0, idx);
        result.skillOut = spec.slice(idx + 1);
      }
      continue;
    }
    if (a === "--send-payload") {
      // format: codeHexOrDec:text
      const spec = String(argv[++i] || "");
      const idx = spec.indexOf(":");
      if (idx > 0) {
        const codeRaw = spec.slice(0, idx);
        const text = spec.slice(idx + 1);
        const code = codeRaw.startsWith("0x") ? Number.parseInt(codeRaw, 16) : Number.parseInt(codeRaw, 10);
        if (Number.isFinite(code)) {
          result.sends.push({ type: "payload", code, payload: text });
        }
      }
      continue;
    }
    if (a === "--send-pair") {
      // format: codeHexOrDec:valueHexOrDec
      const spec = String(argv[++i] || "");
      const idx = spec.indexOf(":");
      if (idx > 0) {
        const codeRaw = spec.slice(0, idx);
        const valRaw = spec.slice(idx + 1);
        const code = codeRaw.startsWith("0x") ? Number.parseInt(codeRaw, 16) : Number.parseInt(codeRaw, 10);
        const value = valRaw.startsWith("0x") ? Number.parseInt(valRaw, 16) : Number.parseInt(valRaw, 10);
        if (Number.isFinite(code) && Number.isFinite(value)) {
          result.sends.push({ type: "pair", code, value });
        }
      }
      continue;
    }
  }
  return result;
}

function u32beToHex(v) {
  return `0x${(v >>> 0).toString(16).padStart(8, "0")}`;
}

function parseFrames(buffer) {
  const PAYLOAD_CODES = new Set([0x000007db, 0x000007dc, 0x000007e5]);
  const frames = [];
  let offset = 0;
  while (buffer.length - offset >= 8) {
    const code = buffer.readUInt32BE(offset);
    const word2 = buffer.readUInt32BE(offset + 4);
    const maybePayload = PAYLOAD_CODES.has(code) && word2 <= 1024 * 1024 && buffer.length - offset >= 8 + word2;
    if (maybePayload) {
      const payload = buffer.subarray(offset + 8, offset + 8 + word2);
      frames.push({
        type: "payload",
        code,
        len: word2,
        payloadUtf8: payload.toString("utf8"),
        payloadHex: payload.toString("hex")
      });
      offset += 8 + word2;
    } else {
      frames.push({
        type: "pair",
        code,
        value: word2
      });
      offset += 8;
    }
  }
  const remain = buffer.subarray(offset);
  return { frames, remain };
}

function encodePayloadFrame(code, text) {
  const payload = Buffer.from(String(text), "utf8");
  const out = Buffer.alloc(8 + payload.length);
  out.writeUInt32BE(code >>> 0, 0);
  out.writeUInt32BE(payload.length >>> 0, 4);
  payload.copy(out, 8);
  return out;
}

function encodePairFrame(code, value) {
  const out = Buffer.alloc(8);
  out.writeUInt32BE(code >>> 0, 0);
  out.writeUInt32BE(value >>> 0, 4);
  return out;
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const host = "127.0.0.1";
  const server = net.createServer();
  let socketRef = null;
  let received = Buffer.alloc(0);
  const parsedFrames = [];
  let childClosed = false;

  server.on("connection", (socket) => {
    socketRef = socket;
    socket.on("error", () => {});
    socket.on("data", (chunk) => {
      received = Buffer.concat([received, chunk]);
      const parsed = parseFrames(received);
      received = parsed.remain;
      parsedFrames.push(...parsed.frames);
    });

    // Send requested frames shortly after connection is established.
    if (options.sends.length) {
      setTimeout(() => {
        for (const s of options.sends) {
          try {
            if (s.type === "payload") {
              socket.write(encodePayloadFrame(s.code, s.payload));
            } else {
              socket.write(encodePairFrame(s.code, s.value));
            }
          } catch {}
        }
      }, 350);
    }
  });

  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, host, resolve);
  });
  const addr = server.address();
  const port = typeof addr === "object" && addr ? addr.port : 0;

  const args = ["-n", "1", "-s", host, "-c", String(port)];
  if (options.logFile) {
    args.push("-l", options.logFile);
  }
  if (options.skillProcFlag) {
    args.push("-k");
  }
  if (options.skillProc) {
    args.push("-k", options.skillProc);
  }
  if (options.skillIn && options.skillOut) {
    args.push("-j", options.skillIn, options.skillOut);
  }
  if (options.useX) {
    args.push("-x", options.cmd);
  }

  const child = spawn(exePath, args, {
    cwd: process.cwd(),
    windowsHide: true,
    env: {
      ...process.env,
      ...(options.debugServ ? { CDS_DEBUG_SERV: options.debugServ } : {})
    }
  });

  let stdout = "";
  let stderr = "";
  child.stdout.on("data", (d) => (stdout += d.toString()));
  child.stderr.on("data", (d) => (stderr += d.toString()));

  const exitInfo = await new Promise((resolve) => {
    const t = setTimeout(() => {
      try {
        child.kill();
      } catch {}
      resolve({ timeout: true, code: null });
    }, options.durationMs);
    child.on("close", (code) => {
      clearTimeout(t);
      childClosed = true;
      resolve({ timeout: false, code });
    });
  });

  try {
    if (socketRef) {
      socketRef.destroy();
    }
  } catch {}
  try {
    server.close();
  } catch {}

  const out = {
    exe: exePath,
    args,
    timeout: exitInfo.timeout,
    exitCode: exitInfo.code,
    stdout: stdout.trim(),
    stderr: stderr.trim(),
    frames: parsedFrames.map((f) =>
      f.type === "pair"
        ? {
            type: "pair",
            code: f.code,
            codeHex: u32beToHex(f.code),
            value: f.value,
            valueHex: u32beToHex(f.value)
          }
        : {
            type: "payload",
            code: f.code,
            codeHex: u32beToHex(f.code),
            len: f.len,
            payloadUtf8: f.payloadUtf8,
            payloadHex: f.payloadHex
          }
    )
  };

  console.log(JSON.stringify(out, null, 2));
}

main().catch((error) => {
  console.error(error && error.stack ? error.stack : String(error));
  process.exit(1);
});
