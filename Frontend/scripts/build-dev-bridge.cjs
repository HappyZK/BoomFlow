#!/usr/bin/env node
/**
 * Ensures `Cadence/boomflow_bridge_server.exe` is built from `Native/cadence_bridge_server`
 * before launching local desktop dev (`npm run dev:desktop`), so dev and release run
 * the exact same Go bridge binary instead of diverging on legacy Node.js fallback scripts.
 */

const fs = require("fs");
const path = require("path");
const {
  BRIDGE_SERVER_EXE,
  buildNativeBridgeServer
} = require("./build-opensource-cadence-resources.cjs");

function getLatestSourceMtimeMs(nativeRoot) {
  let latest = 0;
  if (!fs.existsSync(nativeRoot)) {
    return latest;
  }
  for (const entry of fs.readdirSync(nativeRoot, { withFileTypes: true })) {
    if (!entry.isFile()) continue;
    if (!entry.name.endsWith(".go") && entry.name !== "go.mod" && entry.name !== "go.sum") {
      continue;
    }
    if (entry.name.endsWith("_test.go")) continue;
    const stat = fs.statSync(path.join(nativeRoot, entry.name));
    if (stat.mtimeMs > latest) {
      latest = stat.mtimeMs;
    }
  }
  return latest;
}

async function main() {
  const projectRoot = path.resolve(__dirname, "..");
  const repoRoot = path.resolve(projectRoot, "..");
  const nativeRoot = path.join(repoRoot, "Native", "cadence_bridge_server");
  const targetExe = path.join(repoRoot, "Cadence", BRIDGE_SERVER_EXE);
  const tempExe = `${targetExe}.tmp`;
  const force = process.argv.includes("--force");

  if (!force && fs.existsSync(targetExe)) {
    const targetMtime = fs.statSync(targetExe).mtimeMs;
    const sourceMtime = getLatestSourceMtimeMs(nativeRoot);
    if (sourceMtime > 0 && targetMtime >= sourceMtime) {
      process.stdout.write(`[dev-bridge] ${BRIDGE_SERVER_EXE} is up to date.\n`);
      return;
    }
  }

  try {
    await buildNativeBridgeServer(repoRoot, tempExe);
  } catch (error) {
    if (fs.existsSync(tempExe)) {
      fs.rmSync(tempExe, { force: true });
    }
    process.stderr.write(
      `[dev-bridge] Skipping Go bridge rebuild (${error && error.message ? error.message : String(error)})\n`
    );
    return;
  }

  try {
    fs.renameSync(tempExe, targetExe);
    process.stdout.write(`[dev-bridge] Built ${targetExe}\n`);
  } catch (error) {
    const code = error && error.code ? String(error.code) : "";
    if (fs.existsSync(tempExe)) {
      fs.rmSync(tempExe, { force: true });
    }
    if (code === "EBUSY" || code === "EPERM" || code === "EACCES") {
      process.stderr.write(
        `[dev-bridge] ${BRIDGE_SERVER_EXE} is locked by a running Allegro/Capture process; close or restart the bridge to apply updates.\n`
      );
      return;
    }
    throw error;
  }
}

main().catch((error) => {
  process.stderr.write(`[dev-bridge] ${error && error.message ? error.message : String(error)}\n`);
  process.exit(1);
});
