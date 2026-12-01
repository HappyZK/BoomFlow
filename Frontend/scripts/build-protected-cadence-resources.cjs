const fs = require("fs");
const crypto = require("crypto");
const os = require("os");
const path = require("path");
const { spawn } = require("child_process");

const CADENCE_RESOURCE_STAGE = path.join("src-tauri", "generated", "protected-cadence");
const PROTECTED_TAURI_CONFIG = path.join("src-tauri", "generated", "tauri.protected-resources.json");
const PROTECTED_NSIS_HOOKS = path.join("src-tauri", "generated", "protected-install-hooks.nsh");
const PROTECTED_BUILD_CONFIG_FILE = "protected-build.config.json";
const ALLEGRO_SKILL_PASSWORD_ENV = "BOOMFLOW_ALLEGRO_SKILL_PASSWORD";
const CAPTURE_PAYLOAD_PASSWORD_ENV = "BOOMFLOW_CAPTURE_PAYLOAD_PASSWORD";
const ALLEGRO_SKILL_INTERPRETER_ENV = "BOOMFLOW_CNSKILL";
const CARGO_ENV = "BOOMFLOW_CARGO";
const GO_ENV = "BOOMFLOW_GO";
const BRIDGE_SERVER_EXE = "boomflow_bridge_server.exe";
const ALLEGRO_MAIN_FILE = "boomflow_bridge.il";
const ALLEGRO_PROTECTED_ENTRY_FILE = "boomflow_bridge.protected.il";
const ALLEGRO_ENCRYPTED_EXTENSION = ".ile";
const CAPTURE_MAIN_FILE = "capture_bridge.tcl";
const CAPTURE_PROTECTED_ENTRY_FILE = "capture_bridge.protected.tcl";
const CAPTURE_PROTECTED_PAYLOAD_FILE = "capture_bridge.bfp";
const CAPTURE_NATIVE_DLL = "boomflow_capture_native.dll";
const CAPTURE_PAYLOAD_MAGIC = Buffer.from("BFCAP001", "ascii");

function trim(value) {
  return String(value || "").trim();
}

function readJsonFileIfExists(filePath) {
  if (!fs.existsSync(filePath)) {
    return {};
  }
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch (error) {
    throw new Error(`Cannot parse protected build config: ${filePath}\n${error.message}`);
  }
}

function resolveAllegroSkillPassword(projectRoot) {
  const envPassword = trim(process.env[ALLEGRO_SKILL_PASSWORD_ENV]);
  if (envPassword) {
    return envPassword;
  }

  const configPath = path.join(projectRoot, PROTECTED_BUILD_CONFIG_FILE);
  const config = readJsonFileIfExists(configPath);
  return trim(config.allegroSkillPassword);
}

function resolveCapturePayloadPassword(projectRoot, fallbackPassword) {
  const envPassword = trim(process.env[CAPTURE_PAYLOAD_PASSWORD_ENV]);
  if (envPassword) {
    return envPassword;
  }

  const configPath = path.join(projectRoot, PROTECTED_BUILD_CONFIG_FILE);
  const config = readJsonFileIfExists(configPath);
  return trim(config.capturePayloadPassword) || fallbackPassword;
}

function toPosixPath(value) {
  return String(value).replace(/\\/g, "/");
}

function escapeSkillString(value) {
  return toPosixPath(value).replace(/\\/g, "\\\\").replace(/"/g, "\\\"");
}

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function removeIfExists(target) {
  if (fs.existsSync(target)) {
    fs.rmSync(target, { recursive: true, force: true });
  }
}

function copyRecursive(source, target, filter) {
  const stat = fs.statSync(source);
  if (stat.isDirectory()) {
    ensureDir(target);
    for (const entry of fs.readdirSync(source, { withFileTypes: true })) {
      copyRecursive(
        path.join(source, entry.name),
        path.join(target, entry.name),
        filter
      );
    }
    return;
  }

  if (!filter(source)) {
    return;
  }

  ensureDir(path.dirname(target));
  fs.copyFileSync(source, target);
}

function assertNoPlainSources(stageRoot, options = {}) {
  const blocked = [];
  const visit = (dir) => {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        visit(fullPath);
        continue;
      }
      const normalized = fullPath.replace(/\\/g, "/");
      if (/\/Cadence\/allegro\/.*\.il$/i.test(normalized)) {
        const isGeneratedAllegroLoader = /\/Cadence\/allegro\/boomflow_bridge\.il$/i.test(normalized);
        const content = isGeneratedAllegroLoader ? fs.readFileSync(fullPath, "utf8") : "";
        if (
          !isGeneratedAllegroLoader ||
          !content.includes("boomflow_skill_password") ||
          !content.includes("boomflow_bridge.ile")
        ) {
          blocked.push(fullPath);
        }
      }
      if (/\/Cadence\/capture\/capture_bridge\.tcl$/i.test(normalized)) {
        const content = fs.readFileSync(fullPath, "utf8");
        if (
          !content.includes("BoomFlowCaptureLoader") ||
          !content.includes("boomflow_load_protected_capture") ||
          !content.includes("capture_bridge.bfp") ||
          /namespace\s+eval\s+::BoomFlowCapture\b/.test(content)
        ) {
          blocked.push(fullPath);
        }
      }
      if (/\/Cadence\/capture\/capture_native_smoke_test\.tcl$/i.test(normalized)) {
        blocked.push(fullPath);
      }
    }
  };
  visit(stageRoot);
  if (blocked.length) {
    throw new Error(
      `Protected Cadence resources still contain plain source files:\n${blocked
        .map((item) => `  - ${item}`)
        .join("\n")}`
    );
  }
}

function findOnPath(commandName) {
  const pathEnv = process.env.PATH || "";
  const extensions =
    process.platform === "win32"
      ? (process.env.PATHEXT || ".EXE;.CMD;.BAT;.COM")
          .split(";")
          .filter(Boolean)
      : [""];

  for (const dir of pathEnv.split(path.delimiter)) {
    if (!dir) continue;
    for (const ext of extensions) {
      const candidate = path.join(dir, commandName.endsWith(ext) ? commandName : `${commandName}${ext}`);
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
        return candidate;
      }
    }
  }
  return "";
}

function resolveCargo() {
  const configured = trim(process.env[CARGO_ENV]);
  if (configured) {
    if (!fs.existsSync(configured)) {
      throw new Error(`${CARGO_ENV} does not exist: ${configured}`);
    }
    return configured;
  }

  const pathCandidate = findOnPath("cargo.exe") || findOnPath("cargo");
  if (pathCandidate) return pathCandidate;

  const home = process.env.USERPROFILE || process.env.HOME || "";
  const userCargo = home ? path.join(home, ".cargo", "bin", process.platform === "win32" ? "cargo.exe" : "cargo") : "";
  if (userCargo && fs.existsSync(userCargo)) {
    return userCargo;
  }

  return "";
}

function resolveGo() {
  const configured = trim(process.env[GO_ENV]);
  if (configured) {
    if (!fs.existsSync(configured)) {
      throw new Error(`${GO_ENV} does not exist: ${configured}`);
    }
    return configured;
  }

  const pathCandidate = findOnPath("go.exe") || findOnPath("go");
  if (pathCandidate) return pathCandidate;

  const localAppData = process.env.LOCALAPPDATA || "";
  const candidates = [
    localAppData ? path.join(localAppData, "Programs", "go", "bin", "go.exe") : "",
    "C:\\Program Files\\Go\\bin\\go.exe",
    "D:\\Program Files\\Go\\bin\\go.exe"
  ].filter(Boolean);
  for (const cand of candidates) {
    if (fs.existsSync(cand)) {
      return cand;
    }
  }
  return "";
}

async function buildNativeBridgeServer(repoRoot, outputPath) {
  const nativeRoot = path.join(repoRoot, "Native", "cadence_bridge_server");
  const goMod = path.join(nativeRoot, "go.mod");
  const prebuiltPath = path.join(repoRoot, "Cadence", BRIDGE_SERVER_EXE);

  const goPath = resolveGo();
  if (goPath && fs.existsSync(goMod)) {
    ensureDir(path.dirname(outputPath));
    await run(
      goPath,
      ["build", "-trimpath", "-ldflags=-s -w", "-o", outputPath, "."],
      {
        cwd: nativeRoot,
        env: { ...process.env, CGO_ENABLED: "0" }
      }
    );
    if (!fs.existsSync(outputPath)) {
      throw new Error(`Native bridge server build did not create binary: ${outputPath}`);
    }
    return outputPath;
  }

  if (fs.existsSync(prebuiltPath)) {
    ensureDir(path.dirname(outputPath));
    fs.copyFileSync(prebuiltPath, outputPath);
    return outputPath;
  }

  throw new Error(
    [
      `Cannot build ${BRIDGE_SERVER_EXE} because Go was not found.`,
      `Install Go 1.21+ or set ${GO_ENV}=path\\to\\go.exe (or place prebuilt ${prebuiltPath}).`
    ].join("\n")
  );
}

function findUnder(root, fileNames, maxDepth = 6) {
  if (!root || !fs.existsSync(root)) return "";
  const normalizedNames = new Set(fileNames.map((item) => item.toLowerCase()));
  const queue = [{ dir: root, depth: 0 }];

  while (queue.length) {
    const { dir, depth } = queue.shift();
    let entries = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }

    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isFile() && normalizedNames.has(entry.name.toLowerCase())) {
        return fullPath;
      }
      if (entry.isDirectory() && depth < maxDepth) {
        queue.push({ dir: fullPath, depth: depth + 1 });
      }
    }
  }
  return "";
}

function resolveCnskill(projectRoot) {
  const configured = trim(process.env[ALLEGRO_SKILL_INTERPRETER_ENV]);
  if (configured) {
    if (!fs.existsSync(configured)) {
      throw new Error(`${ALLEGRO_SKILL_INTERPRETER_ENV} does not exist: ${configured}`);
    }
    return configured;
  }

  const pathCandidate = findOnPath("cnskill.exe") || findOnPath("cnskill");
  if (pathCandidate) return pathCandidate;

  const roots = [
    process.env.CDSROOT,
    process.env.CDSHOME,
    path.parse(projectRoot).root ? path.join(path.parse(projectRoot).root, "Cadence") : "",
    "C:\\Cadence",
    "D:\\Cadence",
    "E:\\Cadence",
    "F:\\Cadence"
  ];

  for (const root of roots) {
    const candidate = findUnder(root, ["cnskill.exe", "cnskill"], 8);
    if (candidate) return candidate;
  }

  throw new Error(
    `Cannot find cnskill.exe. Set ${ALLEGRO_SKILL_INTERPRETER_ENV} to Cadence cnskill.exe.`
  );
}

function run(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      stdio: options.stdio || "inherit",
      cwd: options.cwd,
      env: options.env || process.env,
      shell: false
    });
    child.on("error", reject);
    child.on("exit", (code, signal) => {
      if (signal) {
        reject(new Error(`${command} terminated by signal ${signal}`));
        return;
      }
      if (code !== 0) {
        reject(new Error(`${command} failed with exit code ${code}`));
        return;
      }
      resolve();
    });
  });
}

function copyIfExists(source, target) {
  if (!fs.existsSync(source)) return false;
  ensureDir(path.dirname(target));
  fs.copyFileSync(source, target);
  return true;
}

async function encryptAllegroFile(cnskillPath, inputPath, outputPath, password, env) {
  const scriptPath = path.join(
    fs.mkdtempSync(path.join(os.tmpdir(), "boomflow-skill-encrypt-")),
    "encrypt.il"
  );
  const script = [
    `ret = errset(encrypt("${escapeSkillString(inputPath)}" "${escapeSkillString(outputPath)}" "${escapeSkillString(password)}") t)`,
    "unless(ret",
    `  printf("BoomFlow SKILL encryption failed: ${escapeSkillString(inputPath)}\\n")`,
    "  exit(1)",
    ")",
    "exit(0)",
    ""
  ].join("\n");
  fs.writeFileSync(scriptPath, script, "utf8");
  await run(cnskillPath, ["-nongraph", scriptPath], { env });
  if (!fs.existsSync(outputPath)) {
    throw new Error(`SKILL encryption did not create output: ${outputPath}`);
  }
}

function createProtectedCapturePayload(sourcePath, outputPath, password) {
  const plaintext = fs.readFileSync(sourcePath);
  const salt = crypto.randomBytes(16);
  const nonce = crypto.randomBytes(12);
  const key = crypto.pbkdf2Sync(password, salt, 210000, 32, "sha256");
  const cipher = crypto.createCipheriv("aes-256-gcm", key, nonce);
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  const payload = Buffer.concat([CAPTURE_PAYLOAD_MAGIC, salt, nonce, tag, encrypted]);
  ensureDir(path.dirname(outputPath));
  fs.writeFileSync(outputPath, payload);
}

function assertAllegroProtectedEntryMatchesPassword(entryPath, password) {
  const content = fs.readFileSync(entryPath, "utf8");
  const escapedPassword = escapeSkillString(password);
  if (content.includes(password) || content.includes(escapedPassword)) {
    return;
  }
  throw new Error(
    [
      `Protected Allegro entry password does not match the build password: ${entryPath}`,
      `Update ${ALLEGRO_PROTECTED_ENTRY_FILE} or ${PROTECTED_BUILD_CONFIG_FILE}/allegroSkillPassword before building.`
    ].join("\n")
  );
}

async function buildCaptureNativeExtension(repoRoot, projectRoot) {
  const nativeRoot = path.join(repoRoot, "Native", "capture_tcl_extension");
  const cargoToml = path.join(nativeRoot, "Cargo.toml");
  if (!fs.existsSync(cargoToml)) {
    throw new Error(`Capture native extension project was not found: ${cargoToml}`);
  }

  const cargoPath = resolveCargo();
  if (!cargoPath) {
    throw new Error(
      [
        "Cargo was not found; Capture native DLL cannot be built.",
        `Install Rust or set ${CARGO_ENV}=path\\to\\cargo.exe to build ${CAPTURE_NATIVE_DLL}.`
      ].join("\n")
    );
  }

  const env = { ...process.env };
  const capturePayloadPassword = resolveCapturePayloadPassword(
    projectRoot,
    resolveAllegroSkillPassword(projectRoot)
  );
  if (!trim(capturePayloadPassword)) {
    throw new Error(
      `Missing Capture payload password. Set ${CAPTURE_PAYLOAD_PASSWORD_ENV} or protected-build.config.json/capturePayloadPassword.`
    );
  }
  env.BOOMFLOW_CAPTURE_PAYLOAD_PASSWORD = capturePayloadPassword;
  const cadenceTclRoot = trim(process.env.BOOMFLOW_CADENCE_TCL_ROOT) || findCadenceTclRoot(repoRoot);
  if (cadenceTclRoot) {
    env.LIB = `${path.join(cadenceTclRoot, "lib")}${path.delimiter}${env.LIB || ""}`;
    env.PATH = `${path.join(cadenceTclRoot, "bin")}${path.delimiter}${env.PATH || ""}`;
  }

  await run(cargoPath, ["build", "--release"], {
    cwd: nativeRoot,
    env
  });

  const dllPath = path.join(nativeRoot, "target", "release", CAPTURE_NATIVE_DLL);
  if (!fs.existsSync(dllPath)) {
    throw new Error(`Capture native extension build did not create DLL: ${dllPath}`);
  }
  return dllPath;
}

function findCadenceTclRoot(repoRoot) {
  const roots = [
    process.env.CDSROOT,
    process.env.CDSHOME,
    path.parse(repoRoot).root ? path.join(path.parse(repoRoot).root, "Cadence") : "",
    "C:\\Cadence",
    "D:\\Cadence",
    "E:\\Cadence",
    "F:\\Cadence"
  ];

  for (const root of roots) {
    if (!root || !fs.existsSync(root)) continue;
    const candidate = findUnder(root, ["tcl86.dll"], 8);
    if (candidate) {
      const binDir = path.dirname(candidate);
      const maybeTclRoot = path.dirname(binDir);
      if (fs.existsSync(path.join(maybeTclRoot, "include", "tcl.h"))) {
        return maybeTclRoot;
      }
    }
  }
  return "";
}

function createProtectedTauriConfig(projectRoot, stageRoot, hookPath) {
  const configPath = path.join(projectRoot, PROTECTED_TAURI_CONFIG);
  ensureDir(path.dirname(configPath));
  const relativeSource = path
    .relative(path.join(projectRoot, "src-tauri"), path.join(stageRoot, "Cadence"))
    .replace(/\\/g, "/");
  const relativeHook = path
    .relative(path.join(projectRoot, "src-tauri"), hookPath)
    .replace(/\\/g, "/");
  const payload = {
    bundle: {
      windows: {
        nsis: {
          installerHooks: relativeHook
        }
      },
      resources: {
        [relativeSource]: "Cadence"
      }
    }
  };
  fs.writeFileSync(configPath, `${JSON.stringify(payload, null, 2)}\n`, "utf8");
  return { configPath, hookPath };
}

function toNsisPath(value) {
  return String(value).replace(/[\\/]+/g, "\\");
}

function createProtectedNsisHooks(projectRoot, allegroSourceRoot, allegroFiles) {
  const hookPath = path.join(projectRoot, PROTECTED_NSIS_HOOKS);
  ensureDir(path.dirname(hookPath));
  const plainToolDeletes = allegroFiles
    .map((sourceFile) => path.relative(allegroSourceRoot, sourceFile))
    .filter((relative) => /^tools[\\/].*\.il$/i.test(relative))
    .map((relative) => `  Delete "$INSTDIR\\Cadence\\allegro\\${toNsisPath(relative)}"`)
    .sort();
  const staleSourceDeletes = [
    `  Delete "$INSTDIR\\Cadence\\allegro\\${ALLEGRO_PROTECTED_ENTRY_FILE}"`,
    "  Delete \"$INSTDIR\\Cadence\\allegro\\tcp_bridge_server.js\"",
    "  Delete \"$INSTDIR\\Cadence\\capture\\capture_router_server.js\"",
    "  Delete \"$INSTDIR\\Cadence\\capture\\BRIDGE_DEBUG.md\"",
    "  Delete \"$INSTDIR\\Cadence\\capture\\capture_bridge.protected.tcl\"",
    "  Delete \"$INSTDIR\\Cadence\\capture\\debug_bridge.py\""
  ];
  const content = [
    "!macro NSIS_HOOK_PREINSTALL",
    "  !insertmacro CheckIfAppIsRunning \"${MAINBINARYNAME}.exe\" \"${PRODUCTNAME}\"",
    "  RMDir /r \"$INSTDIR\\Cadence\\allegro\\tools\"",
    ...staleSourceDeletes,
    "  ClearErrors",
    "!macroend",
    "",
    "!macro NSIS_HOOK_POSTINSTALL",
    ...plainToolDeletes,
    ...staleSourceDeletes,
    "  ClearErrors",
    "!macroend",
    ""
  ].join("\n");
  fs.writeFileSync(hookPath, content, "utf8");
  return hookPath;
}

function findFiles(root, fileName) {
  const matches = [];
  if (!fs.existsSync(root)) return matches;
  const visit = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        visit(fullPath);
      } else if (entry.name.toLowerCase() === fileName.toLowerCase()) {
        matches.push(fullPath);
      }
    }
  };
  visit(root);
  return matches;
}

function assertProtectedInstallerDoesNotPackagePlainAllegroSources(projectRoot) {
  const tauriTargetRoot = path.join(projectRoot, "src-tauri", "target");
  const installerScripts = ["release", "debug"].flatMap((profile) =>
    findFiles(path.join(tauriTargetRoot, profile, "nsis"), "installer.nsi")
  );
  if (!installerScripts.length) {
    return;
  }

  const blocked = [];
  for (const installerScript of installerScripts) {
    const content = fs.readFileSync(installerScript, "utf8");
    for (const line of content.split(/\r?\n/)) {
      if (!/\bFile\s+\/a\b/i.test(line)) continue;
      const normalizedLine = line.replace(/\//g, "\\");
      if (/\\oname=Cadence\\allegro\\tools\\[^\"]+\.il\"/i.test(normalizedLine)) {
        blocked.push(`${installerScript}: ${line.trim()}`);
        continue;
      }
      if (/\\oname=Cadence\\allegro\\boomflow_bridge\.protected\.il\"/i.test(normalizedLine)) {
        blocked.push(`${installerScript}: ${line.trim()}`);
        continue;
      }
      if (/\\\.\.\\\.\.\\Cadence\\allegro\\.*\.il\"/i.test(normalizedLine)) {
        blocked.push(`${installerScript}: ${line.trim()}`);
      }
    }
  }

  if (blocked.length) {
    throw new Error(
      `NSIS installer still packages plain Allegro SKILL sources:\n${blocked
        .map((item) => `  - ${item}`)
        .join("\n")}`
    );
  }
}

async function buildProtectedCadenceResources(projectRoot) {
  const repoRoot = path.resolve(projectRoot, "..");
  const sourceCadenceRoot = path.join(repoRoot, "Cadence");
  const stageRoot = path.join(projectRoot, CADENCE_RESOURCE_STAGE);
  const stageCadenceRoot = path.join(stageRoot, "Cadence");
  const password = resolveAllegroSkillPassword(projectRoot);

  if (!password) {
    throw new Error(
      `Missing Allegro SKILL encryption password. Set ${ALLEGRO_SKILL_PASSWORD_ENV} or protected-build.config.json/allegroSkillPassword before running the signed desktop build.`
    );
  }
  if (!fs.existsSync(sourceCadenceRoot)) {
    throw new Error(`Cadence source directory was not found: ${sourceCadenceRoot}`);
  }

  removeIfExists(stageRoot);
  ensureDir(stageCadenceRoot);

  copyRecursive(sourceCadenceRoot, stageCadenceRoot, (filePath) => {
    const normalized = filePath.replace(/\\/g, "/");
    if (/\/Cadence\/allegro\/.*\.il$/i.test(normalized)) return false;
    if (/\/Cadence\/allegro\/tcp_bridge_server\.js$/i.test(normalized)) return false;
    if (/\/Cadence\/capture\/capture_router_server\.js$/i.test(normalized)) return false;
    if (/\/Cadence\/capture\/capture_bridge\.protected\.tcl$/i.test(normalized)) return false;
    if (/\/Cadence\/capture\/capture_bridge\.tcl$/i.test(normalized)) return false;
    if (/\/Cadence\/capture\/debug_bridge\.py$/i.test(normalized)) return false;
    if (/\/Cadence\/capture\/BRIDGE_DEBUG\.md$/i.test(normalized)) return false;
    if (/\/OFF-PAGE\.OLBlck$/i.test(normalized)) return false;
    return true;
  });

  const cnskillPath = resolveCnskill(repoRoot);
  const skillEnv = {
    ...process.env,
    PATH: `${path.dirname(cnskillPath)}${path.delimiter}${process.env.PATH || ""}`
  };
  if (!trim(skillEnv.CDSROOT)) {
    const toolsDir = path.dirname(cnskillPath);
    const maybeRoot = path.resolve(toolsDir, "..", "..");
    if (fs.existsSync(maybeRoot)) {
      skillEnv.CDSROOT = maybeRoot;
    }
  }

  const allegroSourceRoot = path.join(sourceCadenceRoot, "allegro");
  const allegroStageRoot = path.join(stageCadenceRoot, "allegro");
  const allegroProtectedEntry = path.join(allegroSourceRoot, ALLEGRO_PROTECTED_ENTRY_FILE);
  if (!fs.existsSync(allegroProtectedEntry)) {
    throw new Error(`Protected Allegro entry file was not found: ${allegroProtectedEntry}`);
  }
  assertAllegroProtectedEntryMatchesPassword(allegroProtectedEntry, password);
  const allegroFiles = [
    path.join(allegroSourceRoot, ALLEGRO_MAIN_FILE),
    ...fs
      .readdirSync(path.join(allegroSourceRoot, "tools"))
      .filter((item) => item.toLowerCase().endsWith(".il"))
      .map((item) => path.join(allegroSourceRoot, "tools", item))
  ];

  for (const sourceFile of allegroFiles) {
    const relative = path.relative(allegroSourceRoot, sourceFile);
    const targetFile = path.join(
      allegroStageRoot,
      relative.replace(/\.il$/i, ALLEGRO_ENCRYPTED_EXTENSION)
    );
    ensureDir(path.dirname(targetFile));
    await encryptAllegroFile(cnskillPath, sourceFile, targetFile, password, skillEnv);
  }

  fs.copyFileSync(allegroProtectedEntry, path.join(allegroStageRoot, ALLEGRO_MAIN_FILE));

  const captureStageRoot = path.join(stageCadenceRoot, "capture");
  const nativeDll = await buildCaptureNativeExtension(repoRoot, projectRoot);
  const nativeCopied = nativeDll
    ? copyIfExists(nativeDll, path.join(captureStageRoot, "native", CAPTURE_NATIVE_DLL))
    : false;

  if (!nativeCopied) {
    throw new Error(
      [
        "Capture bridge cannot be protected because the native payload DLL is unavailable.",
        `Install Rust/Cargo or set ${CARGO_ENV}=path\\to\\cargo.exe to build ${CAPTURE_NATIVE_DLL}.`
      ].join("\n")
    );
  }
  const capturePayloadPassword = resolveCapturePayloadPassword(projectRoot, password);
  createProtectedCapturePayload(
    path.join(sourceCadenceRoot, "capture", CAPTURE_MAIN_FILE),
    path.join(captureStageRoot, CAPTURE_PROTECTED_PAYLOAD_FILE),
    capturePayloadPassword
  );
  const captureProtectedEntry = path.join(
    sourceCadenceRoot,
    "capture",
    CAPTURE_PROTECTED_ENTRY_FILE
  );
  if (!fs.existsSync(captureProtectedEntry)) {
    throw new Error(`Protected Capture entry file was not found: ${captureProtectedEntry}`);
  }
  fs.copyFileSync(captureProtectedEntry, path.join(captureStageRoot, CAPTURE_MAIN_FILE));
  const captureMode = `encrypted native payload ${CAPTURE_PROTECTED_PAYLOAD_FILE}`;

  const bridgeServerOutput = path.join(stageCadenceRoot, BRIDGE_SERVER_EXE);
  await buildNativeBridgeServer(repoRoot, bridgeServerOutput);

  assertNoPlainSources(stageCadenceRoot);

  const hookPath = createProtectedNsisHooks(projectRoot, allegroSourceRoot, allegroFiles);
  const { configPath } = createProtectedTauriConfig(projectRoot, stageRoot, hookPath);
  process.stdout.write(
    [
      "  Protected Cadence resources prepared:",
      `    Stage: ${stageCadenceRoot}`,
      `    Tauri config: ${configPath}`,
      `    NSIS hooks: ${hookPath}`,
      `    Allegro: encrypted .il files to ${ALLEGRO_ENCRYPTED_EXTENSION}`,
      `    Capture: ${captureMode}`,
      `    Capture native: ${nativeCopied ? CAPTURE_NATIVE_DLL : "not built"}`,
      `    Bridge server: ${BRIDGE_SERVER_EXE} (zero Node.js runtime dependency)`,
      ""
    ].join("\n")
  );
  return { stageRoot, configPath, hookPath };
}

module.exports = {
  CADENCE_RESOURCE_STAGE,
  PROTECTED_TAURI_CONFIG,
  PROTECTED_BUILD_CONFIG_FILE,
  ALLEGRO_SKILL_PASSWORD_ENV,
  CAPTURE_PAYLOAD_PASSWORD_ENV,
  ALLEGRO_SKILL_INTERPRETER_ENV,
  CARGO_ENV,
  GO_ENV,
  BRIDGE_SERVER_EXE,
  buildProtectedCadenceResources,
  assertProtectedInstallerDoesNotPackagePlainAllegroSources
};

if (require.main === module) {
  buildProtectedCadenceResources(process.cwd()).catch((error) => {
    process.stderr.write(`${error && error.message ? error.message : String(error)}\n`);
    process.exit(1);
  });
}
