const fs = require("fs");
const path = require("path");
const { spawn } = require("child_process");

function trim(value) {
  return String(value || "").trim();
}

function resolvePrivateKey(projectRoot) {
  const existing = trim(process.env.TAURI_SIGNING_PRIVATE_KEY);
  if (existing) {
    return existing;
  }

  const configuredPath =
    trim(process.env.BOOMFLOW_TAURI_LOCAL_SIGNING_KEY_PATH) ||
    path.join(projectRoot, ".tauri-updater", "boomflow-updater.key");

  if (!fs.existsSync(configuredPath)) {
    throw new Error(
      `Local updater private key was not found: ${configuredPath}\n` +
        "You can either:\n" +
        "1. place the key at Frontend/.tauri-updater/boomflow-updater.key\n" +
        "2. set BOOMFLOW_TAURI_LOCAL_SIGNING_KEY_PATH\n" +
        "3. or set TAURI_SIGNING_PRIVATE_KEY directly"
    );
  }

  const privateKey = fs.readFileSync(configuredPath, "utf8");
  if (!trim(privateKey)) {
    throw new Error(`Local updater private key is empty: ${configuredPath}`);
  }
  return privateKey;
}

function quoteForCmdExe(value) {
  const text = String(value);
  if (!text) {
    return '""';
  }
  if (!/[\s"&<>^|()]/.test(text)) {
    return text;
  }
  return `"${text.replace(/"/g, '""')}"`;
}

async function main() {
  const projectRoot = process.cwd();
  const privateKey = resolvePrivateKey(projectRoot);
  const tauriArgs = ["tauri", "build", ...process.argv.slice(2)];

  const env = {
    ...process.env,
    CI: trim(process.env.CI) || "true",
    TAURI_SIGNING_PRIVATE_KEY: privateKey,
    TAURI_SIGNING_PRIVATE_KEY_PASSWORD:
      process.env.TAURI_SIGNING_PRIVATE_KEY_PASSWORD ?? ""
  };
  delete env.TAURI_SIGNING_PRIVATE_KEY_PATH;

  await new Promise((resolve, reject) => {
    const child =
      process.platform === "win32"
        ? spawn(
            "cmd.exe",
            ["/d", "/s", "/c", ["npx", ...tauriArgs].map(quoteForCmdExe).join(" ")],
            {
              cwd: projectRoot,
              env,
              stdio: "inherit"
            }
          )
        : spawn("npx", tauriArgs, {
            cwd: projectRoot,
            env,
            stdio: "inherit"
          });

    child.on("error", reject);
    child.on("exit", (code, signal) => {
      if (signal) {
        reject(new Error(`Signed desktop build terminated by signal: ${signal}`));
        return;
      }
      if (code !== 0) {
        reject(new Error(`Signed desktop build failed with exit code ${code}.`));
        return;
      }
      resolve();
    });
  });
}

main().catch((error) => {
  process.stderr.write(`${error && error.message ? error.message : String(error)}\n`);
  process.exit(1);
});
