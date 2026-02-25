const { spawnSync } = require("child_process");
const path = require("path");

const labScript = path.join(__dirname, "protocol-lab.js");
const nodeExe = process.execPath;

const cmd = "cmd /c set /p x= & echo GOT:%x%";
const payload = "ABC\r\n";

function runOne(code) {
  const hex = `0x${code.toString(16)}`;
  const args = [
    labScript,
    "--cmd",
    cmd,
    "--duration",
    "1800",
    "--send-payload",
    `${hex}:${payload}`
  ];
  const result = spawnSync(nodeExe, args, {
    encoding: "utf8",
    windowsHide: true,
    maxBuffer: 8 * 1024 * 1024
  });

  if (result.error) {
    return { code, ok: false, error: result.error.message };
  }
  if (result.status !== 0) {
    return { code, ok: false, error: `status=${result.status} stderr=${result.stderr || ""}` };
  }
  let parsed = null;
  try {
    parsed = JSON.parse(result.stdout);
  } catch (e) {
    return { code, ok: false, error: `json_parse_failed: ${e.message}` };
  }

  const frames = Array.isArray(parsed.frames) ? parsed.frames : [];
  const gotFrame = frames.find((f) => f.type === "payload" && String(f.payloadUtf8 || "").includes("GOT:"));
  const hasExit = frames.some((f) => f.type === "payload" && Number(f.code) === 0x07f1);
  return {
    code,
    ok: Boolean(gotFrame),
    timeout: Boolean(parsed.timeout),
    hasExit,
    gotText: gotFrame ? gotFrame.payloadUtf8 : "",
    frameCount: frames.length
  };
}

function main() {
  const start = 0x07d0;
  const end = 0x07ff;
  const results = [];
  for (let code = start; code <= end; code += 1) {
    const r = runOne(code);
    results.push(r);
    const label = `0x${code.toString(16)}`;
    if (r.ok) {
      console.log(`${label} => OK got=${JSON.stringify(r.gotText)} timeout=${r.timeout} hasExit=${r.hasExit}`);
    } else {
      console.log(`${label} => miss timeout=${r.timeout} hasExit=${r.hasExit}`);
    }
  }

  const hits = results.filter((r) => r.ok);
  console.log("\n=== Summary ===");
  console.log(`tested: ${results.length}`);
  console.log(`hits: ${hits.length}`);
  for (const h of hits) {
    console.log(`hit code=0x${h.code.toString(16)} got=${JSON.stringify(h.gotText)}`);
  }
}

main();

