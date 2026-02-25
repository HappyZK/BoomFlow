const { spawn } = require("child_process");
const net = require("net");
const path = require("path");

const exePath = "D:\\Cadence\\SPB_17.2\\tools\\bin\\cdsServIpc.exe";
const host = "127.0.0.1";
const preferredPort = 0;
const timeoutMs = 8000;
const childCommand = process.argv.slice(2).join(" ") || "test";

function hexDump(buffer, max = 256) {
  const slice = buffer.subarray(0, Math.min(buffer.length, max));
  const hex = Array.from(slice, (b) => b.toString(16).padStart(2, "0")).join(" ");
  return `${hex}${buffer.length > max ? " ..." : ""}`;
}

async function main() {
  let clientSocket = null;
  let captured = Buffer.alloc(0);

  const server = net.createServer((socket) => {
    clientSocket = socket;
    socket.on("error", () => {});
    socket.on("data", (chunk) => {
      captured = Buffer.concat([captured, chunk]);
      // Intentionally keep socket open briefly to capture follow-up frames.
      setTimeout(() => {
        try {
          socket.end();
        } catch {}
      }, 300);
    });
  });

  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(preferredPort, host, resolve);
  });
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : 0;

  const args = ["-n", "1", "-s", host, "-c", String(port), "-x", childCommand];
  const child = spawn(exePath, args, {
    cwd: process.cwd(),
    windowsHide: true
  });

  let stdout = "";
  let stderr = "";
  child.stdout.on("data", (d) => (stdout += d.toString()));
  child.stderr.on("data", (d) => (stderr += d.toString()));

  const result = await new Promise((resolve) => {
    const timer = setTimeout(() => {
      try {
        child.kill();
      } catch {}
      resolve({ timeout: true, code: null });
    }, timeoutMs);

    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ timeout: false, code });
    });
  });

  try {
    if (clientSocket) {
      clientSocket.destroy();
    }
  } catch {}
  server.close();

  console.log("=== cdsServIpc sniff result ===");
  console.log(`exe: ${exePath}`);
  console.log(`args: ${args.join(" ")}`);
  console.log(`exitCode: ${result.code}`);
  console.log(`timeout: ${result.timeout}`);
  console.log(`stdout: ${stdout.trim() || "(empty)"}`);
  console.log(`stderr: ${stderr.trim() || "(empty)"}`);
  console.log(`capturedBytes: ${captured.length}`);
  console.log(`capturedHex: ${hexDump(captured)}`);
}

main().catch((error) => {
  console.error(error && error.stack ? error.stack : String(error));
  process.exit(1);
});
