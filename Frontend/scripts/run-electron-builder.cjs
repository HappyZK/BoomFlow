const { spawn } = require("child_process");
const readline = require("readline");

const DEFAULT_OTA_BASE_URL = "https://updates.example.com";

function withNodeOption(existing, option) {
  const normalizedExisting = String(existing || "").trim();
  if (!normalizedExisting) {
    return option;
  }
  return normalizedExisting.includes(option) ? normalizedExisting : `${normalizedExisting} ${option}`;
}

function shouldSkipLine(line) {
  if (!line) {
    return false;
  }
  return /duplicate dependency references\s+dependencies=\[/.test(line);
}

function pipeWithFiltering(input, output) {
  const rl = readline.createInterface({
    input,
    crlfDelay: Infinity
  });
  rl.on("line", (line) => {
    if (shouldSkipLine(line)) {
      return;
    }
    output.write(`${line}\n`);
  });
}

const args = process.argv.slice(2);
if (!args.length) {
  process.stderr.write("Usage: node scripts/run-electron-builder.cjs <electron-builder args...>\n");
  process.exit(1);
}

const versionOverride = String(process.env.BOOMSKILL_APP_VERSION || "").trim();
const outputDirOverride = String(process.env.BOOMSKILL_ELECTRON_OUTPUT_DIR || "").trim();
const normalizedArgs = [...args];
if (versionOverride) {
  normalizedArgs.push(`--config.extraMetadata.version=${versionOverride}`);
}
if (outputDirOverride) {
  normalizedArgs.push(`--config.directories.output=${outputDirOverride}`);
}

const cliPath = require.resolve("electron-builder/out/cli/cli.js");
const child = spawn(process.execPath, [cliPath, ...normalizedArgs], {
  cwd: process.cwd(),
  env: {
    ...process.env,
    BOOMSKILL_OTA_BASE_URL:
      String(process.env.BOOMSKILL_OTA_BASE_URL || "").trim() || DEFAULT_OTA_BASE_URL,
    NODE_OPTIONS: withNodeOption(process.env.NODE_OPTIONS, "--no-deprecation"),
    CSC_IDENTITY_AUTO_DISCOVERY: process.env.CSC_IDENTITY_AUTO_DISCOVERY || "false"
  },
  shell: false,
  windowsHide: true,
  stdio: ["inherit", "pipe", "pipe"]
});

pipeWithFiltering(child.stdout, process.stdout);
pipeWithFiltering(child.stderr, process.stderr);

child.on("error", (error) => {
  process.stderr.write(`${error && error.message ? error.message : String(error)}\n`);
  process.exit(1);
});

child.on("close", (code) => {
  process.exit(typeof code === "number" ? code : 1);
});
